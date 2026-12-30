import { describe, expect, it } from 'bun:test';

import { ConfigFake } from './Fakes/ConfigFake.js';
import { GptModelsProvider } from './GptModelsProvider.js';
import { createContainer } from './inversify.config.js';
import { GptModelQueryTool } from './Tools/GptModelQueryTool.js';
import { GptModelSetterTool } from './Tools/GptModelSetterTool.js';

describe('GPT model selection', () => {
  for (const id of ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'] as const) {
    it(`offers and selects ${id} with low reasoning effort`, async () => {
      const config = new ConfigFake();
      const container = createContainer(undefined, config);
      const setter = container.get(GptModelSetterTool);
      const query = container.get(GptModelQueryTool);

      expect(setter.description).toContain(id);
      expect(query.description).toContain(id);
      expect(await setter.invoke(` ${id} `)).toBe(`Success: ${id} will be used from now on.`);
      expect(await query.invoke('')).toBe(id);
      const client = container.get(GptModelsProvider).getModel(config.gptModel);
      expect(client).toMatchObject({
        model: `${id}/openai`,
        useResponsesApi: true,
        streaming: true,
        caller: { maxRetries: 2 },
        modelKwargs: { reasoning: { effort: 'low' } },
        verbosity: 'low',
      });
    });
  }
});
