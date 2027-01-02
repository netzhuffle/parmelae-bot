import { test, expect } from 'bun:test';

import { AIMessage } from '@langchain/core/messages';

import { ChatGptService } from '../ChatGptService.js';
import { ChatOpenAiFake } from '../Fakes/ChatOpenAiFake.js';
import { GptModels } from '../GptModelsProvider.js';
import { ImagePromptGenerator } from './ImagePromptGenerator.js';

test('generate', async () => {
  const chatOpenAiFake = new ChatOpenAiFake(new AIMessage('expanded prompt'));
  const sut = new ImagePromptGenerator(
    new ChatGptService(chatOpenAiFake.asProvider(GptModels.Luna)),
  );

  const response = await sut.generate('image description');

  expect(response).toBe('expanded prompt');
  expect(chatOpenAiFake.request).toHaveLength(6);
  expect(chatOpenAiFake.request?.[5]).toMatchObject({ text: 'image description' });
});
