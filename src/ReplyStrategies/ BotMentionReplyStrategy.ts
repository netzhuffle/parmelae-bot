import { injectable } from 'inversify';

import { AllowlistedReplyStrategy } from '../AllowlistedReplyStrategy.js';
import { Config } from '../Config.js';
import { GeneratedReplyDelivery } from '../GeneratedReplyDelivery.js';
import { TelegramMessageWithRelations } from '../Repositories/Types.js';
import { renderTelegramMarkdownSource } from '../TelegramMarkdownSource.js';

/**
 * Handles messages mentioning or replying to the bot in allowlisted chats.
 */
@injectable()
export class BotMentionReplyStrategy extends AllowlistedReplyStrategy {
  constructor(
    private readonly delivery: GeneratedReplyDelivery,
    config: Config,
  ) {
    super(config);
  }

  willHandleAllowlisted(message: TelegramMessageWithRelations): boolean {
    const mention = `@${this.config.primaryBot.username}`;
    return (
      message.text.includes(mention) ||
      message.text.includes(renderTelegramMarkdownSource(mention)) ||
      message.replyToMessage?.from.username === this.config.primaryBot.username
    );
  }

  handle(message: TelegramMessageWithRelations): Promise<void> {
    return this.delivery.deliver(
      { trigger: message, conversationEndpointId: message.id },
      'DIRECT',
    );
  }
}
