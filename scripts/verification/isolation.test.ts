import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { workerCommand } from './isolation.js';

const probe = join(import.meta.dir, 'isolation-probe.ts');

test('caught network and command attempts fail verification', async () => {
  const result = await runProbe('guarded', 'http://127.0.0.1:1/');
  expect(result.exit).toBe(1);
  expect(result.stdout).toBe(
    'ready\n["Blocked fetch","Blocked Bun.spawn","Blocked Bun.spawnSync","Blocked Bun.$"]\n',
  );
});

test('the OS stops calls that bypass the runtime guards', async () => {
  let hits = 0;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      hits++;
      return new Response('unexpected');
    },
  });
  try {
    for (const mode of ['network', 'child']) {
      const result = await runProbe(mode, server.url.href);
      expect(result.stdout).toBe('ready\n');
      expect(result.signal).toBe(process.platform === 'darwin' ? 'SIGKILL' : 'SIGSYS');
    }
    expect(hits).toBe(0);
  } finally {
    await server.stop(true);
  }
});

async function runProbe(mode: string, url: string) {
  const child = Bun.spawn([...workerCommand(probe), mode, url], {
    env: { PATH: '/usr/bin:/bin', BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 3000,
  });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(stderr).toBe('');
  return { exit, stdout, signal: child.signalCode };
}
