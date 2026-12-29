import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import type { Action, Receipt } from './protocol.js';

const installationSchema = z.object({
  scratch: z.string(),
  secondaryBot: z.boolean(),
  username: z.string(),
  defaults: z.unknown(),
});

export async function readInstallation(directory: string) {
  return installationSchema.parse(await Bun.file(join(directory, 'installation.json')).json());
}

export class Evidence {
  private step = 0;

  constructor(private readonly directory: string) {}

  action(action: Action) {
    this.step++;
    const json = JSON.stringify(action);
    appendFileSync(join(this.directory, 'actions.jsonl'), json + '\n');
    this.line('> ' + json.slice(0, 160));
  }

  record(receipt: Receipt & { code?: number; signal?: string | number | null }) {
    appendFileSync(
      join(this.directory, 'events.jsonl'),
      JSON.stringify({ step: this.step, ...receipt }) + '\n',
    );
    if ('state' in receipt && receipt.state) {
      const state = receipt.state;
      writeFileSync(join(this.directory, 'state.json'), JSON.stringify(state, null, 2));

      this.line(
        state.messages.length +
          ' messages, ' +
          state.history.length +
          ' stored, ' +
          state.turns.length +
          ' turns',
      );
    }
    switch (receipt.type) {
      case 'telegram':
        this.line(new Date(receipt.event.at).toISOString() + ' ' + receipt.event.method);
        break;
      case 'model':
        this.line('model ' + receipt.turn.id + ' ' + receipt.turn.request.model);
        break;
      case 'failed':
        this.line('failed ' + receipt.detail.slice(0, 250));
        break;
      case 'snapshot':
        break;
      default:
        this.line(JSON.stringify(receipt).slice(0, 160));
    }
  }

  private line(description: string) {
    appendFileSync(join(this.directory, 'timeline.txt'), this.step + ' ' + description + '\n');
  }
}
