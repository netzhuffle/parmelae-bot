import { describe, beforeEach, it, expect } from 'bun:test';

import { AIMessage } from '@langchain/core/messages';

import { ChatGptService } from '../ChatGptService.js';
import { ChatOpenAiFake } from '../Fakes/ChatOpenAiFake.js';
import { createTestToolConfig } from '../Fakes/createTestToolConfig.js';
import { TelegramServiceFake } from '../Fakes/TelegramServiceFake.js';
import { GptModels } from '../GptModelsProvider.js';
import { ImageService } from '../ImageService.js';
import { ImagePromptGenerator } from '../MessageGenerators/ImagePromptGenerator.js';
import type { ToolContext } from '../ToolContext.js';
import { imageTool } from './imageTool.js';
const TEST_CHAT_ID = '123456789';

describe('imageTool', () => {
  let telegramFake: TelegramServiceFake;
  let encoded: string;
  let config: { configurable: ToolContext };

  beforeEach(() => {
    telegramFake = new TelegramServiceFake();

    const chatOpenAiFake = new ChatOpenAiFake(
      new AIMessage('A professional photo of a hamster, ultra HD quality'),
    );
    const imagePromptGenerator = new ImagePromptGenerator(
      new ChatGptService(chatOpenAiFake.asProvider(GptModels.Luna)),
    );
    config = createTestToolConfig({
      chatId: BigInt(TEST_CHAT_ID),
      imagePromptGenerator,
      imageService: new ImageService(async () => ({ data: [{ b64_json: encoded }] })),
      telegramService: telegramFake,
    });
  });

  it('should successfully generate and send an image', async () => {
    encoded = 'AQID';

    const result = await imageTool.invoke(
      {
        prompt: 'Foto eines Hamsters',
      },
      config,
    );

    expect(result).toBe(
      'Successfully sent the image to the Telegram chat: A professional photo of a hamster, ultra HD quality',
    );
    expect(telegramFake.request).toEqual({
      method: 'sendImage',
      image: Buffer.from([1, 2, 3]),
      caption: 'A professional photo of a hamster, ultra HD quality',
      chatId: TEST_CHAT_ID,
    });
  });

  it('should handle failed image generation', async () => {
    encoded = 'invalid base64';

    const result = await imageTool.invoke(
      {
        prompt: 'Foto eines Hamsters',
      },
      config,
    );

    expect(result).toBe('No image was sent. Tell the requester that image generation failed.');
    expect(telegramFake.request).toBeUndefined();
  });
});
