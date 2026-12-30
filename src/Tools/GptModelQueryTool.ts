import { Tool } from '@langchain/core/tools';
import { injectable } from 'inversify';

import { Config } from '../Config.js';
import { gptModelIds } from '../GptModelsProvider.js';

@injectable()
export class GptModelQueryTool extends Tool {
  name = 'gpt-model-query';

  description = `Returns the current GPT model. Available models: ${gptModelIds.join(', ')}. Input should be an empty string.`;

  constructor(private readonly config: Config) {
    super();
  }

  protected _call(): Promise<string> {
    return Promise.resolve(this.config.gptModel);
  }
}
