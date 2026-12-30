import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

export const serverName = 'offline-world';
const action = z.enum(['status', 'start', 'stop']);
export const minecraftSchema = z.union([
  z.strictObject({ action, stdout: z.string() }),
  z.strictObject({ action, stderr: z.string() }),
]);
export type MinecraftStep = z.infer<typeof minecraftSchema>;
export const commandSchema = z.object({ at: z.number(), argv: z.array(z.string()) });
type Command = z.infer<typeof commandSchema>;

export class Minecraft {
  readonly commands: Command[] = [];
  private readonly pending: MinecraftStep[] = [];

  constructor(
    private readonly record: (command: Command) => void,
    private readonly fail: (detail: string) => void,
  ) {}

  plan(step: MinecraftStep) {
    this.pending.push(step);
  }

  check() {
    const next = this.pending.at(0);
    if (next) throw new Error('Unused Minecraft command ' + next.action);
  }

  runCommand = async (argv: string[]): Promise<string> => {
    const command = { at: Date.now(), argv: [...argv] };
    this.commands.push(command);
    this.record(command);
    const step = this.pending.shift();
    if (
      !step ||
      !isDeepStrictEqual(argv, ['sudo', '/usr/local/bin/mscs', step.action, serverName])
    ) {
      const detail =
        'Unexpected command ' + JSON.stringify(argv) + ' expected ' + (step?.action ?? 'none');
      this.fail(detail);
      throw new Error(detail);
    }
    if ('stderr' in step) throw Object.assign(new Error(step.stderr), { stderr: step.stderr });
    return step.stdout;
  };
}
