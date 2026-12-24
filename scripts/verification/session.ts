import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { workerCommand } from './isolation.js';
import type { ResponseScript } from './model.js';
import { type Action, type Receipt, receiptSchema } from './protocol.js';
import type { Input } from './telegram.js';

async function* responses(
  stdout: ReadableStream<Uint8Array>,
  events: string,
): AsyncGenerator<Receipt, never> {
  let pending = '';
  const decoder = new TextDecoder();
  for await (const chunk of stdout) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
    pending = lines.pop()!;
    for (const line of lines) {
      const receipt = receiptSchema.parse(JSON.parse(line));
      if (receipt.type === 'model') appendFileSync(events, line + '\n');
      else yield receipt;
    }
  }
  throw new Error('Worker exited without a response');
}

export type Session = Awaited<ReturnType<typeof launch>>;

export async function launch({ evidenceRoot = Bun.env.PARMELAE_EVIDENCE_DIR ?? tmpdir() } = {}) {
  mkdirSync(evidenceRoot, { recursive: true });
  const evidenceDir = mkdtempSync(resolve(evidenceRoot, 'verification-'));
  const id = basename(evidenceDir);
  const scratch = mkdtempSync(resolve(tmpdir(), 'parmelae-'));
  const start = () =>
    Bun.spawn(workerCommand(join(import.meta.dir, 'worker.ts')), {
      cwd: resolve(import.meta.dir, '../..'),
      env: {
        VERIFICATION_ID: id,
        TMPDIR: scratch,
        TZ: 'UTC',
        USERNAME: 'TestBot',
        TELEGRAM_TOKEN: '1:offline',
        CHAT_ALLOWLIST: '-42,2,-44',
        OPENAI_API_KEY: 'offline',
        HELICONE_API_KEY: 'offline',
        SERPAPI_API_KEY: 'offline',
        DATABASE_URL: 'file:' + scratch + '/chat.db',
      },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: Bun.file(join(evidenceDir, 'worker.log')),
    });

  let child: ReturnType<typeof start> | undefined;
  try {
    child = start();
    writeFileSync(
      join(evidenceDir, 'installation.json'),
      JSON.stringify({ id, scratch, pid: child.pid }),
    );
  } catch (error) {
    child?.kill('SIGKILL');
    await child?.exited;
    rmSync(scratch, { recursive: true, force: true });
    throw error;
  }

  const worker = child;
  const events = join(evidenceDir, 'events.jsonl');
  const stream = responses(worker.stdout, events);
  let phase: 'idle' | 'busy' | 'closed' = 'idle';

  async function request<T extends Receipt['type']>(action: Action, expected: T) {
    assert(phase === 'idle', 'Session is ' + phase);
    phase = 'busy';
    let timedOut = false;
    const watchdog = setTimeout(() => {
      timedOut = true;
      worker.kill('SIGKILL');
    }, 15000);
    try {
      const line = JSON.stringify(action) + '\n';
      appendFileSync(join(evidenceDir, 'actions.jsonl'), line);
      await worker.stdin.write(line);
      await worker.stdin.flush();
      const { value } = await stream.next();
      if (value.type === 'failed') throw new Error(value.detail);
      assert(value.type === expected, 'Unexpected receipt ' + value.type);
      if (value.type === 'ready') assert.equal(value.id, id);
      if (value.type === 'closed') {
        await worker.stdin.end();
        assert.equal(await worker.exited, 0);
        phase = 'closed';
      } else {
        phase = 'idle';
      }
      appendFileSync(events, JSON.stringify(value) + '\n');
      return value as Extract<Receipt, { type: T }>;
    } catch (error) {
      phase = 'closed';
      worker.kill('SIGKILL');
      const code = await worker.exited;
      const detail = timedOut
        ? 'Worker timed out during ' + action.type
        : error instanceof Error
          ? error.message
          : String(error);
      appendFileSync(
        events,
        JSON.stringify({ type: 'failed', detail, code, signal: worker.signalCode }) + '\n',
      );
      throw new Error(detail + ' (evidence in ' + evidenceDir + ')', { cause: error });
    } finally {
      clearTimeout(watchdog);
      if (phase === 'closed') rmSync(scratch, { recursive: true, force: true });
    }
  }

  const ready = () => request({ type: 'ready' }, 'ready');
  await ready();
  return {
    id,
    evidenceDir,
    ready,
    async plan(steps: ResponseScript[]) {
      await request({ type: 'plan', steps }, 'settled');
    },
    async random(value: number) {
      await request({ type: 'random', value }, 'settled');
    },
    async advance(milliseconds: number) {
      await request({ type: 'advance', milliseconds }, 'settled');
    },
    async restart() {
      await request({ type: 'restart' }, 'settled');
    },
    async reset() {
      await request({ type: 'close' }, 'closed');
      return launch({ evidenceRoot });
    },
    async send(input: Input) {
      await request({ type: 'send', input }, 'settled');
    },
    async inspect() {
      return (await request({ type: 'inspect' }, 'snapshot')).state;
    },
    async close() {
      if (phase !== 'closed') await request({ type: 'close' }, 'closed');
    },
  };
}
