import { Tool } from '@langchain/core/tools';
import { injectable } from 'inversify';

import { Config } from '../Config.js';
import { gptModelIds, GptModels } from '../GptModelsProvider.js';

@injectable()
export class GptModelSetterTool extends Tool {
  name = 'gpt-model-set';

  description = `Set the GPT model by ID. Available models: ${gptModelIds.join(', ')}. The default is ${GptModels.Sol}.`;

  constructor(private readonly config: Config) {
    super();
  }

  protected _call(arg: string): Promise<string> {
    const input = arg.trim();
    const model = gptModelIds.find((id) => id === input);
    if (!model) {
      return Promise.resolve(
        `Error: Unknown model name. Available models: ${gptModelIds.join(', ')}.`,
      );
    }

    this.config.gptModel = model;
    return Promise.resolve(`Success: ${model} will be used from now on.`);
  }
}
