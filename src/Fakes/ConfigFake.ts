import { normalizeUsername } from '../BotIdentityContext.js';
import type { Config } from '../Config.js';
import type { BotConfiguration } from '../ConfigInterfaces.js';
import { type GptModel, GptModels } from '../GptModelsProvider.js';
import type { Identity } from '../MessageGenerators/Identities/Identity.js';

export class ConfigFake implements Config {
  public gptModel: GptModel = GptModels.Sol;
  public identityByChatId = new Map<bigint, Identity>();
  public readonly primaryBot: BotConfiguration = {
    username: 'testbot',
    telegramToken: 'fake-telegram-token',
    defaultIdentity: null,
  };
  public readonly bots: readonly BotConfiguration[] = [this.primaryBot];
  public readonly openAiKey = 'fake-openai-key';
  public readonly heliconeApiKey = 'fake-helicone-key';
  public readonly sentryDsn = null;
  public readonly serpApiApiKey = 'fake-serpapi-key';
  public readonly chatAllowlist = [BigInt(123), BigInt(456)];

  getBotByUsername(username: string): BotConfiguration | undefined {
    const normalized = normalizeUsername(username);
    return this.bots.find((bot) => normalizeUsername(bot.username) === normalized);
  }
}
