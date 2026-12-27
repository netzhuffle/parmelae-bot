export const Commands = {
  /** Informs the user about the capabilities of the bot. */
  Info: 'info',
  /** Tells the user that the command is unknown. */
  Unknown: 'unknown',
} as const;

export type Command = (typeof Commands)[keyof typeof Commands];

export function parseCommand(text: string): Command | 'comment' | undefined {
  const name = /^\/(.*)@/.exec(text)?.[1];
  if (name === undefined || name === 'comment' || name === Commands.Info) return name;
  return Commands.Unknown;
}
