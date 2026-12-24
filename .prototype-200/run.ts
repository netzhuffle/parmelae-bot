import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { age } from './db.ts';

type Mode = 'runtime' | 'injected';
type Storage = 'file' | 'memory';
type Phase = 'bench' | 'seed' | 'resume' | 'reset' | 'after-delivery' | 'near-due' | 'same-process' | 'stock-memory';
type Entry = Record<string, any>;

const directory = await mkdtemp(resolve('.prototype-200/evidence-'));
console.log(directory);
const evidencePath = resolve(directory, 'events.jsonl');
const bench = new Map<string, Entry[]>();
let runCount = 0;
let failed = 0;

async function run(phase: Phase, mode: Mode, storage: Storage,
  label: string, shift = 0, barrier?: string) {
  const started = Bun.nanoseconds();
  const process = Bun.spawn([Bun.which('bun')!, 'test', './.prototype-200/child.test.ts'], {
    env: {PATH: Bun.env.PATH!, TZ: 'UTC', LANG: 'C', EXP_PHASE: phase, EXP_MODE: mode,
      EXP_DB: storage, EXP_LABEL: label, EXP_SHIFT: String(shift),
      EXP_PATH: resolve(directory, label + '.sqlite'), ...(barrier ? {EXP_BARRIER: barrier} : {})},
    stdout: 'pipe', stderr: 'pipe',
  });
  const errors = new Response(process.stderr).text();
  const decoder = new TextDecoder();
  let buffer = '';
  const events: Entry[] = [];
  const capture = (line: string) => {
    if (!line.startsWith('{')) return;
    const event = JSON.parse(line);
    if (event.event === 'ready') event.spawnToReadyMs = age(started);
    events.push(event);
  };
  for await (const chunk of process.stdout) {
    buffer += decoder.decode(chunk, {stream:true});
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) capture(line);
  }
  capture(buffer);
  const [code, stderr] = await Promise.all([process.exited, errors]);
  const wallMs = age(started);
  runCount++;
  if (code !== 0) failed++;
  await appendFile(evidencePath, [...events, {event: 'process', phase, mode, storage, label, code, wallMs, stderr}].map(event => JSON.stringify(event)).join('\n') + '\n');
  assert.equal(code, 0, label + ' ' + phase + '\n' + stderr);
  return events;
}

const stats = (values: number[]) => {
  const sorted = values.toSorted((a,b) => a-b);
  return {median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1)};
};

let expectedSchema: string | undefined;
for (let round = 0; round < 5; round++) {
  for (const [mode, storage] of [
    ['injected', 'file'], ['injected', 'memory'], ['runtime', 'file'], ['runtime', 'memory']
  ] as const) {
    const results = await run('bench', mode, storage, `bench-${round}-${mode}-${storage}`);
    const result = results.find(event => event.event === 'ready')!;
    assert.deepEqual(result.migrations, {applied: 33, skipped: 0});
    expectedSchema ??= result.schemaHash;
    assert.equal(result.schemaHash, expectedSchema);
    const key = mode + '/' + storage;
    if (!bench.has(key)) bench.set(key, []);
    bench.get(key)!.push(result);
  }
}
const benchmark = Object.fromEntries([...bench].map(([key, results]) => [key, {
  n: results.length,
  ...Object.fromEntries(['spawnToReadyMs', 'readyMs', 'migrationMs', 'queryMs'].map(field =>
    [field, stats(results.map(result => result[field]))])),
}]));

for (const mode of ['injected', 'runtime'] as const) {
  for (const storage of ['file', 'memory'] as const) {
    const key = mode + '-' + storage;
    const a = key + '-A';
    const b = key + '-B';
    const barrier = resolve(directory, key);
    await mkdir(barrier);
    const launches = (phase: Phase, withBarrier = false) => Promise.all([
      run(phase, mode, storage, a, 0, withBarrier ? barrier : undefined),
      run(phase, mode, storage, b, 27_000, withBarrier ? barrier : undefined),
    ]);
    await launches('seed', storage === 'memory');
    await launches('resume', storage === 'file');
    await launches('after-delivery');
    for (const label of [a, b]) {
      if (storage === 'file') await rm(resolve(directory, label + '.sqlite'));
    }
    await launches('reset');
  }
  await run('seed', mode, 'file', mode + '-near');
  await run('near-due', mode, 'file', mode + '-near');
}
await run('same-process', 'runtime', 'file', 'scope');
await run('stock-memory', 'runtime', 'memory', 'stock');
const result = {revision: Bun.spawnSync(['git', 'rev-parse', 'HEAD']).stdout.toString().trim(),
  runtime: Bun.version, cores: navigator.hardwareConcurrency,
  runCount, failed, schema: expectedSchema, benchmark};
await Bun.write(resolve(directory, 'summary.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
