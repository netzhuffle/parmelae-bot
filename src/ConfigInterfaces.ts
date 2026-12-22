import type { GptModel } from './GptModelsProvider.js';

export interface BotConfiguration {
  readonly username: string;
  readonly telegramToken: string;
  readonly defaultIdentity: string | null;
}

export interface BotConfig {
  readonly primaryBot: BotConfiguration;
  readonly bots: readonly BotConfiguration[];
  getBotByUsername(username: string): BotConfiguration | undefined;
}

export interface GptConfig {
  gptModel: GptModel;
}
