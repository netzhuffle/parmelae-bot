import { DallEAPIWrapper } from '@langchain/openai';

import { DallEService } from '../DallEService.js';

export class DallEServiceFake extends DallEService {
  request?: { prompt: string };
  result?: { url: string | null };

  constructor() {
    super(new DallEAPIWrapper({ apiKey: 'fake-key' }));
  }

  override async generateImage(prompt: string): Promise<string | null> {
    this.request = { prompt };
    return Promise.resolve(this.result?.url ?? null);
  }
}
