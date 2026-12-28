import { ErrorService } from './ErrorService.js';

/** Work started by the clock or during startup, independent of individual updates. */
export class BackgroundTasks {
  constructor(
    private readonly scheduleTimer: (
      start: () => void,
      delay: number,
    ) => ReturnType<typeof setTimeout> = (start, delay) => setTimeout(start, delay),
  ) {}

  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly running = new Set<Promise<void>>();
  private failures?: unknown[];

  now(): number {
    return Date.now();
  }

  captureFailures(): void {
    this.failures = [];
  }

  run(task: Promise<unknown>, report = ErrorService.log): void {
    const completion = task.then(
      () => undefined,
      (error: unknown) => {
        this.failures?.push(error);
        report(error);
      },
    );
    this.running.add(completion);
    void completion.then(() => this.running.delete(completion));
  }

  schedule(start: () => void, delay: number): void {
    const timer = this.scheduleTimer(() => {
      this.timers.delete(timer);
      start();
    }, delay);
    this.timers.add(timer);
  }

  /** Wait for work already started, including any sends started by recovery. */
  async drain(): Promise<void> {
    while (this.running.size > 0) {
      // oxlint-disable-next-line no-await-in-loop -- A finishing task can start more independent work.
      await Promise.all(this.running);
    }
    if (this.failures?.length) {
      throw new AggregateError(this.failures.splice(0), 'Background work failed');
    }
  }

  cancelTimers(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }
}
