import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
const run = async (i) => {
  const bun = realpathSync(process.execPath);
  const launch =
    process.platform === 'darwin'
      ? ['/usr/bin/sandbox-exec', '-f', 'seatbelt.sb', '-D', 'BUN=' + bun, bun]
      : [bun];
  const start = performance.now();
  const proc = Bun.spawn(
    [...launch, '--no-env-file', 'prototype.ts', ...(i % 2 ? ['--overlap'] : [])],
    { env: { PATH: '/usr/bin:/bin', TZ: 'UTC' }, stdout: 'pipe', stderr: 'pipe' },
  );
  const errors = new Response(proc.stderr).text();
  let text = '',
    ready = 0;
  for await (const chunk of proc.stdout) {
    text += Buffer.from(chunk).toString();
    if (!ready && text.includes('ready')) ready = performance.now() - start;
  }
  assert.equal(await proc.exited, 0, await errors);
  assert(ready > 0);
  assert.equal(text.match(/sent Meet Bob/g)?.length, 1);
  assert(text.includes('OK 1767255600000 1767255600000'));
  return { ready, total: performance.now() - start };
};
for (let i = 0; i < 5; i++)
  for (const count of [1, 4]) {
    const start = performance.now();
    const runs = await Promise.all(Array.from({ length: count }, (_, idx) => run(idx)));
    console.log(JSON.stringify({ count, ms: performance.now() - start, runs }));
  }
