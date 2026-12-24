import type { Telegraf } from 'telegraf';

import { Bot } from './Bot.js';
import { BotManager } from './BotManager.js';
import { Config } from './Config.js';
import { createContainer } from './inversify.config.js';
import type { RunCommand } from './Tools/minecraftServerCommand.js';

interface ApplicationOptions {
  config?: Config;
  configureBot?: (bot: Telegraf, username: string) => void;
  runCommand?: RunCommand;
}

export async function createApplication({
  config = new Config(),
  configureBot,
  runCommand,
}: ApplicationOptions = {}): Promise<Bot> {
  const container = createContainer(runCommand, config);
  if (configureBot) {
    const manager = container.get(BotManager);
    for (const { username } of config.bots) {
      configureBot(manager.getBot(username), username);
    }
  }
  return container.getAsync(Bot);
}
