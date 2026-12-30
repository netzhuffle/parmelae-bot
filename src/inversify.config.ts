import 'reflect-metadata/lite';
import { ChatOpenAI, DallEAPIWrapper, OpenAIEmbeddings } from '@langchain/openai';
import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';
import { Container } from 'inversify';

import { BackgroundTasks } from './BackgroundTasks.js';
import { Config } from './Config.js';
import { PrismaClient } from './generated/prisma/client.js';
import { gptModelIds, GptModelsProvider, GptModelsSettings } from './GptModelsProvider.js';
import { MessageUsageService } from './MessageUsageService.js';
import { chatPrices, embeddingPrices, imagePrices } from './OpenAiPricing.js';
import { ReminderService } from './Reminders/ReminderService.js';
import { getDatabaseUrl } from './RuntimePaths.js';
import { TelegramService } from './TelegramService.js';
import { RUN_COMMAND, runCommand, type RunCommand } from './Tools/minecraftServerCommand.js';

const embeddingModel = 'text-embedding-3-small';
const image = { model: 'dall-e-3', size: '1024x1024', quality: 'hd' } as const;

class MeteredDallE extends DallEAPIWrapper {
  constructor(apiKey: string, usage: MessageUsageService) {
    super({ ...image, apiKey });
    this.client = this.client.withOptions({
      fetch: usage.fetchFor(imagePrices[image.model][image.quality][image.size]),
    });
  }
}

export function createContainer(
  execute: RunCommand = runCommand,
  config = new Config(),
): Container {
  const container = new Container({
    defaultScope: 'Singleton',
    autobind: true,
  });

  container.bind(Config).toConstantValue(config);
  container.bind(ReminderService).toDynamicValue((context) => {
    const telegram = context.get(TelegramService);
    return new ReminderService(
      context.get(PrismaClient),
      context.get(BackgroundTasks),
      (text, chatId) => telegram.send(text, chatId),
    );
  });
  container.bind<RunCommand>(RUN_COMMAND).toConstantValue(execute);
  container.bind(GptModelsProvider).toDynamicValue((context) => {
    const usage = context.get(MessageUsageService);
    const models = new Map(
      gptModelIds.map((model) => [
        model,
        new ChatOpenAI({
          ...GptModelsSettings,
          configuration: { fetch: usage.fetchFor(chatPrices[model]) },
          model,
          apiKey: config.openAiKey,
        }),
      ]),
    );
    return new GptModelsProvider(
      models,
      new OpenAIEmbeddings({
        model: embeddingModel,
        configuration: { fetch: usage.fetchFor(embeddingPrices[embeddingModel]) },
        apiKey: config.openAiKey,
      }),
    );
  });
  container
    .bind(DallEAPIWrapper)
    .toDynamicValue(
      (context) => new MeteredDallE(config.openAiKey, context.get(MessageUsageService)),
    );
  container.bind(PrismaClient).toDynamicValue(() => {
    const adapter = new PrismaBunSQLite({
      url: getDatabaseUrl(),
    });

    return new PrismaClient({
      adapter,
      errorFormat: 'pretty',
    });
  });

  return container;
}
