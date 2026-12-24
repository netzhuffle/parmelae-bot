import { installIsolation } from './isolation.js';

// Capture the transport and process APIs before the diagnostic guards replace them.
const rawFetch = fetch;
const rawSpawn = Bun.spawn;
const command = ['/usr/bin/printf', 'probe'];
const attempts: string[] = [];
installIsolation((detail) => attempts.push(detail));

const [, , mode, url] = process.argv;
console.log('ready');
if (mode === 'network') {
  await rawFetch(url, { signal: AbortSignal.timeout(1500) }).catch(() => undefined);
} else if (mode === 'child') {
  try {
    await rawSpawn(command).exited;
  } catch {
    // A caught denial must still stop the process.
  }
} else {
  // A tool may catch every failure, so check the violations independently.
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
