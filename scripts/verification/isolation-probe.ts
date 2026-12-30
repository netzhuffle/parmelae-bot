import { installIsolation } from './isolation.js';

const rawFetch = fetch;
const rawSpawn = Bun.spawn;
const command = ['/usr/bin/printf', 'probe'];
const attempts: string[] = [];
installIsolation((detail) => attempts.push(detail));

const [, , mode, url] = process.argv;
if (!mode || !url) throw new Error('Expected probe mode and URL');
console.log('ready');
if (mode === 'network') {
  await rawFetch(url, { signal: AbortSignal.timeout(1500) }).catch(() => undefined);
} else if (mode === 'child') {
  try {
    await rawSpawn(command).exited;
  } catch {
    process.exit(0);
  }
} else {
  await Promise.allSettled(
    [
      async () => fetch(url),
      async () => Bun.spawn(command),
      async () => Bun.spawnSync(command),
      async () => Bun.$`${command}`,
    ].map((attempt) => attempt()),
  );
  console.log(JSON.stringify(attempts));
  if (attempts.length) process.exitCode = 1;
}
