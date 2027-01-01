import { injectable } from 'inversify';

import { AllowlistedReplyStrategy } from '../AllowlistedReplyStrategy.js';
import { parseCommand } from '../Command.js';
import { Config } from '../Config.js';
import { MessageModel } from '../generated/prisma/models/Message.js';
import { GeneratedReplyDelivery } from '../GeneratedReplyDelivery.js';
import { TelegramMessageWithRelations } from '../Repositories/Types.js';
import { renderTelegramMarkdownSource } from '../TelegramMarkdownSource.js';
import { TelegramService } from '../TelegramService.js';

@injectable()
export class CommentReplyStrategy extends AllowlistedReplyStrategy {
  private readonly onlyUsernameRegExp: RegExp;

  constructor(
    private readonly delivery: GeneratedReplyDelivery,
    config: Config,
    private readonly telegram: TelegramService,
  ) {
    super(config);
    const mention = renderTelegramMarkdownSource(`@${config.primaryBot.username}`);
    this.onlyUsernameRegExp = new RegExp(`^\\w*${RegExp.escape(mention)}\\w*$`, 'is');
  }

  willHandleAllowlisted(message: MessageModel): boolean {
    return (
      parseCommand(message.text) === 'comment' ||
      (message.imageFileId === null && this.onlyUsernameRegExp.test(message.text))
    );
  }

  async handle(message: TelegramMessageWithRelations): Promise<void> {
    if (!message.replyToMessage) {
      if (this.onlyUsernameRegExp.test(message.text)) void this.telegram.sendTyping(message.chatId);
      await this.telegram.replyBotText(
        'Ich würde Ihnen gerne einen Kommentar dazu abgeben, aber dazu müssen Sie mich in einer Antwort auf einen Text fragen, s’il vous plait.',
        message,
      );
      return;
    }
    await this.delivery.deliver(
      {
        trigger: message,
        conversationEndpointId: message.replyToMessage.id,
      },
      'DIRECT',
    );
  }
}
