import 'reflect-metadata/lite';
import { ChatOpenAI, DallEAPIWrapper } from '@langchain/openai';
import { OpenAIEmbeddings } from '@langchain/openai';
import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';
import { Container } from 'inversify';

import { BackgroundTasks } from './BackgroundTasks.js';
import { Config } from './Config.js';
import { PrismaClient } from './generated/prisma/client.js';
import { GptModels, GptModelsProvider, GptModelsSettings } from './GptModelsProvider.js';
import { ReminderService } from './Reminders/ReminderService.js';
import { getDatabaseUrl } from './RuntimePaths.js';
import { TelegramService } from './TelegramService.js';
import { RUN_COMMAND, runCommand, type RunCommand } from './Tools/minecraftServerCommand.js';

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
  container.bind(GptModelsProvider).toDynamicValue(
    () =>
      new GptModelsProvider({
        cheap: new ChatOpenAI({
          ...GptModelsSettings[GptModels.Cheap],
          apiKey: config.heliconeApiKey,
          configuration: {
            baseURL: 'https://ai-gateway.helicone.ai/v1',
          },
        }),
        advanced: new ChatOpenAI({
          ...GptModelsSettings[GptModels.Advanced],
          apiKey: config.heliconeApiKey,
          configuration: {
            baseURL: 'https://ai-gateway.helicone.ai/v1',
          },
        }),
        embeddings: new OpenAIEmbeddings({
          model: 'text-embedding-3-small',
          apiKey: config.openAiKey,
        }),
      }),
  );
  container.bind(DallEAPIWrapper).toDynamicValue(
    () =>
      new DallEAPIWrapper({
        model: 'dall-e-3',
        size: '1024x1024',
        quality: 'hd',
        apiKey: config.openAiKey,
      }),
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
