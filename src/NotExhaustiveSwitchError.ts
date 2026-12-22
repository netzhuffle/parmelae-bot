export class NotExhaustiveSwitchError extends Error {
  constructor(value: never) {
    super(`Unknown value: ${String(value)}`);
  }
}
