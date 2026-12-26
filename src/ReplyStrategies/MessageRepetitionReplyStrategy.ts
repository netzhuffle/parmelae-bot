import { injectable } from 'inversify';

import { MessageModel } from '../generated/prisma/models/Message.js';
import { ReplyStrategy } from '../ReplyStrategy.js';
import { Sticker } from '../Sticker.js';
import { TelegramService } from '../TelegramService.js';

/** Repeats a message that two other users wrote. */
@injectable()
export class MessageRepetitionReplyStrategy implements ReplyStrategy {
  private readonly lastByChat = new Map<
    bigint,
    Pick<MessageModel, 'fromId' | 'text' | 'stickerFileId'>
  >();

  constructor(private telegram: TelegramService) {}

  willHandle(message: MessageModel): boolean {
    const { chatId, fromId, text, stickerFileId } = message;
    const previous = this.lastByChat.get(chatId);
    if (
      previous &&
      previous.fromId !== fromId &&
      previous.stickerFileId === stickerFileId &&
      (stickerFileId !== null || previous.text === text)
    ) {
      this.lastByChat.delete(chatId);
      return true;
    }

    this.lastByChat.set(chatId, { fromId, text, stickerFileId });
    return false;
  }

  async handle(message: MessageModel): Promise<void> {
    if (message.stickerFileId) {
      await this.telegram.send(new Sticker(message.stickerFileId), message.chatId);
      return;
    }

    await this.telegram.send(message.text, message.chatId);
  }
}
