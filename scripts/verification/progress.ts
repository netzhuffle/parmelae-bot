import { AsyncLocalStorage } from 'node:async_hooks';

import type { ResponseScript } from './model.js';
import type { Progress } from './protocol.js';

type TimeoutArgs = [callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]];

interface Work {
  label: string;
  model?: { id: number; resolve: (answer: ResponseScript) => void };
}

export class Tasks {
  private readonly active = new Set<Work>();
  private readonly current = new AsyncLocalStorage<Work>();
  private readonly timers = new Map<
    Parameters<typeof clearTimeout>[0],
    { owner: Work; at: number }
  >();
  private readonly background: Work = { label: 'background' };
  private changed = Promise.withResolvers<void>();
  private failure?: Error;

  constructor() {
    const { timers } = this;
    globalThis.setTimeout = new Proxy(setTimeout, {
      apply: (schedule, receiver, params: TimeoutArgs) => {
        const owner = this.owner();
        if (!this.active.has(owner)) return schedule.apply(receiver, params);
        const [callback, delay, ...args] = params;
        const timer = schedule(
          (...values: unknown[]) => {
            timers.delete(timer);
            callback(...values);
          },
          delay,
          ...args,
        );
        timers.set(timer, { owner, at: Date.now() + Math.max(1, Math.trunc(delay ?? 0)) });
        this.changed.resolve();
        return timer;
      },
    });
    globalThis.clearTimeout = new Proxy(clearTimeout, {
      apply(cancel, receiver, args: Parameters<typeof clearTimeout>) {
        timers.delete(args[0]);
        return cancel.apply(receiver, args);
      },
    });
  }

  private owner() {
    const work = this.current.getStore();
    return work && this.active.has(work) ? work : this.background;
  }

  run(work: Work, start: () => Promise<void>) {
    this.active.add(work);
    void this.current
      .run(work, start)
      .catch((error: unknown) => {
        this.failure = new Error(work.label + ' failed: ' + String(error), { cause: error });
      })
      .finally(() => {
        this.active.delete(work);
        this.changed.resolve();
      });
  }

  hold(id: number) {
    const work = this.owner();
    const { promise, resolve } = Promise.withResolvers<ResponseScript>();
    work.model = { id, resolve };
    this.changed.resolve();
    return promise;
  }

  answer(id: number, response: ResponseScript) {
    for (const work of this.active) {
      if (work.model?.id === id) {
        work.model.resolve(response);
        delete work.model;
        return;
      }
    }
    throw new Error('No held model request for turn ' + id);
  }

  status(): Progress {
    if (!this.active.size) return { type: 'settled' };
    const model: number[] = [];
    const clock: number[] = [];
    for (const work of this.active) {
      if (work.model) model.push(work.model.id);
      else {
        for (const timer of this.timers.values()) {
          if (timer.owner === work) clock.push(timer.at);
        }
      }
    }
    return { type: 'waiting', model, clock: clock.toSorted((a, b) => a - b) };
  }

  async settle(drain: () => Promise<void>, advance?: () => Promise<void>): Promise<Progress> {
    if (advance) {
      this.active.add(this.background);
      await advance();
    }
    this.run(this.background, drain);
    // SDK timeouts can be transient. Let runnable microtasks finish before
    // reporting a live timer as a clock wait.
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- Recheck after the current work has yielded.
      await new Promise<void>((resolve) => setImmediate(resolve));
      if (this.failure) throw this.failure;
      if (
        [...this.active].every(
          (work) => work.model || [...this.timers.values()].some((timer) => timer.owner === work),
        )
      )
        return this.status();
      this.changed = Promise.withResolvers<void>();
      // oxlint-disable-next-line no-await-in-loop -- A completion, hold or scheduled timer can unblock the next check.
      await this.changed.promise;
    }
  }
}
