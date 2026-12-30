import { test, expect } from 'bun:test';

import { AIMessage } from '@langchain/core/messages';

import { ChatGptService } from '../ChatGptService.js';
import { ChatOpenAiFake } from '../Fakes/ChatOpenAiFake.js';
import { GptModels } from '../GptModelsProvider.js';
import { DallEPromptGenerator } from './DallEPromptGenerator.js';

test('generate', async () => {
  const chatOpenAiFake = new ChatOpenAiFake(new AIMessage('DALL-E description'));
  const sut = new DallEPromptGenerator(
    new ChatGptService(chatOpenAiFake.asProvider(GptModels.Luna)),
  );

  const response = await sut.generate('image description');

  expect(response).toBe('DALL-E description');
  expect(chatOpenAiFake.request).toHaveLength(6);
  expect(chatOpenAiFake.request?.[5]).toMatchObject({ text: 'image description' });
});
