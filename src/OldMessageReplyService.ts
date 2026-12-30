import { injectable } from 'inversify';

import { normalizeUsername } from './BotIdentityContext.js';
import { ChatGptService } from './ChatGptService.js';
import { Config } from './Config.js';
import { MessageModel } from './generated/prisma/models/Message.js';
import { OldMessageReplyGenerator } from './MessageGenerators/OldMessageReplyGenerator.js';
import { MessageUsage } from './MessageUsage.js';
import { randomElement } from './randomElement.js';
import { MessageWithUser, TelegramMessage } from './Repositories/Types.js';
import { TelegramService } from './TelegramService.js';

const MINIMUM_MESSAGE_REPLY_LENGTH = 100;

const OLD_MESSAGE_REPLY_PROBABILITY = 0.15;

@injectable()
export class OldMessageReplyService {
  constructor(
    private readonly config: Config,
    private readonly usage: MessageUsage,
    private readonly oldMessageReplyGenerator: OldMessageReplyGenerator,
    private readonly telegramService: TelegramService,
  ) {}

  /**
   * Replies to random old messages with a certain probability.
   *
   * Not more than 1 message per chat receives a reply.
   * @param oldMessages List of old messages
   */
  async reply(oldMessages: MessageWithUser[]): Promise<void> {
    let replyCandidates = oldMessages.filter((message) => this.mayReplyToOldMessage(message));
    while (replyCandidates.length > 0) {
      const randomMessage = randomElement(replyCandidates);

      if (Math.random() < OLD_MESSAGE_REPLY_PROBABILITY) {
        // oxlint-disable-next-line no-await-in-loop -- replies should stay throttled to one random message at a time
        await this.replyToMessage(randomMessage);
      }
      replyCandidates = replyCandidates.filter(
        (message) => message.chatId !== randomMessage.chatId,
      );
    }
  }

  private isTelegramMessage(message: MessageModel): message is TelegramMessage {
    return message.telegramMessageId !== null;
  }

  private async replyToMessage(message: TelegramMessage) {
    const streamSession = this.telegramService.createModelTextSession(
      message.chatId,
      message.telegramMessageId,
    );
    const reply = await this.usage.track(message.id, 'INDIRECT', () =>
      this.oldMessageReplyGenerator.generate(message.text, streamSession),
    );
    await streamSession.sendFinalText(reply);
  }

  private mayReplyToOldMessage(
    message: MessageWithUser,
  ): message is MessageWithUser & TelegramMessage {
    if (!this.isTelegramMessage(message)) {
      return false;
    }

    if (!this.config.chatAllowlist.includes(message.chatId)) {
      return false;
    }

    if (message.text.length < MINIMUM_MESSAGE_REPLY_LENGTH) {
      return false;
    }

    if (message.text.length >= ChatGptService.MAX_INPUT_TEXT_LENGTH) {
      return false;
    }

    if (
      normalizeUsername(message.from.username ?? '') ===
      normalizeUsername(this.config.primaryBot.username)
    ) {
      return false;
    }

    if (message.text.includes('@' + this.config.primaryBot.username)) {
      return false;
    }

    return true;
  }
}
