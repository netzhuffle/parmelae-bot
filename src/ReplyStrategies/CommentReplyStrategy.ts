import { injectable } from 'inversify';

import { AllowlistedReplyStrategy } from '../AllowlistedReplyStrategy.js';
import { Commands } from '../Command.js';
import { CommandService } from '../CommandService.js';
import { Config } from '../Config.js';
import { MessageModel } from '../generated/prisma/models/Message.js';
import { TelegramMessageWithReplyTo } from '../Repositories/Types.js';
import { renderTelegramMarkdownSource } from '../TelegramMarkdownSource.js';
import { TelegramService } from '../TelegramService.js';

/**
 * Comments a message (/comment command) when somebody replies with (just) the bot’s name.
 */
@injectable()
export class CommentReplyStrategy extends AllowlistedReplyStrategy {
  private readonly onlyUsernameRegExp: RegExp;

  constructor(
    private readonly command: CommandService,
    config: Config,
    private readonly telegram: TelegramService,
  ) {
    super(config);
    const mention = renderTelegramMarkdownSource(`@${config.primaryBot.username}`);
    this.onlyUsernameRegExp = new RegExp(`^\\w*${RegExp.escape(mention)}\\w*$`, 'is');
  }

  willHandleAllowlisted(message: MessageModel): boolean {
    return message.imageFileId === null && this.onlyUsernameRegExp.test(message.text);
  }

  async handle(message: TelegramMessageWithReplyTo): Promise<void> {
    void this.telegram.sendTyping(message.chatId);
    const streamSession = this.telegram.createModelTextSession(
      message.chatId,
      message.telegramMessageId,
    );
    await this.command.execute(
      Commands.Comment,
      message,
      (text) => streamSession.sendFinalText(text),
      streamSession,
    );
  }
}
