export interface Controls {
  now(): number;
  setTimeout(callback: () => void, delay: number): number;
  clearTimeout(id: number): void;
  random(): number;
}

export class LocalControls implements Controls {
  #time: number;
  #sequence = 0;
  #timers = new Map<number, {at: number; callback: () => void}>();
  samples: number[] = [];
  constructor(epoch: number) {
    this.#time = epoch;
  }
  now() {
    return this.#time;
  }
  random() {
    const value = this.samples.shift();
    if (value === undefined) throw new Error('Unexpected random call');
    return value;
  }
  setTimeout(callback: () => void, delay: number) {
    const id = ++this.#sequence;
    this.#timers.set(id, {at: this.#time + delay, callback});
    return id;
  }
  clearTimeout(id: number) {
    this.#timers.delete(id);
  }
  async advance(ms: number) {
    const until = this.#time + ms;
    for (;;) {
      const [id, timer] = [...this.#timers]
        .filter(([, timer]) => timer.at <= until)
        .sort((a, b) => a[1].at - b[1].at)[0] ?? [];
      if (id === undefined || timer === undefined) break;
      this.#time = timer.at;
      this.#timers.delete(id);
      timer.callback();
      await settle();
    }
    this.#time = until;
    await settle();
  }
}

export async function settle() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}
