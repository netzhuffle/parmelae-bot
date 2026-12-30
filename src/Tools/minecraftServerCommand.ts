import { $ } from 'bun';

type MinecraftServerAction = 'start' | 'status' | 'stop';

export const RUN_COMMAND = Symbol('runCommand');
export type RunCommand = (argv: string[]) => Promise<string>;

export const runCommand: RunCommand = (argv) => $`${argv}`.text();

export async function runMinecraftServerCommand(
  action: MinecraftServerAction,
  execute: RunCommand,
): Promise<string> {
  const server = Bun.env.MINECRAFT_SERVER_NAME ?? 'atm8';
  try {
    const result = await execute(['sudo', '/usr/local/bin/mscs', action, server]);
    return result.trim();
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? error.stderr : null;
    return `Error: ${typeof stderr === 'string' ? stderr.trim() : 'Unknown error'}`;
  }
}
