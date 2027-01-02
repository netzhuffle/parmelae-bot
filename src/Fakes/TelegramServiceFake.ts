import assert from 'node:assert/strict';

import type * as Typegram from '@telegraf/types';

import { TelegramService } from '../TelegramService.js';
import { BotManagerFake } from './BotManagerFake.js';
import { ConfigFake } from './ConfigFake.js';

export class TelegramServiceFake extends TelegramService {
  public sendBotTextCallArgs: {
    text: string;
    chatId: bigint;
  }[] = [];
  result?: {
    method: 'sendDice';
    value: number;
  };
  request?:
    | {
        method: 'sendDice';
        emoji: string;
        chatId: string;
      }
    | {
        method: 'sendImage';
        image: Buffer;
        caption: string;
        chatId: string;
      };
  public sendCallArgs: {
    message: string | import('../Sticker.js').Sticker;
    chatId: bigint;
  }[] = [];
  public sendReturnData: number[] = [];
  public sendShouldThrow = false;
  public sendError: Error | null = null;

  constructor() {
    const configFake = new ConfigFake();
    const botManagerFake = new BotManagerFake(configFake);
    super(botManagerFake, {
      store: async () => {
        throw new Error('Unexpected message storage');
      },
    });
  }

  override async sendDice(emoji: string, chatId: bigint): Promise<Typegram.Message.DiceMessage> {
    this.request = { method: 'sendDice', emoji, chatId: chatId.toString() };

    assert(
      this.result?.method === 'sendDice',
      'Set sendDice result before calling TelegramServiceFake sendDice',
    );

    return Promise.resolve({
      message_id: 123,
      date: 1234567890,
      chat: { id: Number(chatId), type: 'group', title: 'Test Group' },
      dice: { emoji, value: this.result.value },
    });
  }

  override async replyWithImage(image: Buffer, caption: string, chatId: bigint): Promise<void> {
    this.request = {
      method: 'sendImage',
      image,
      caption,
      chatId: chatId.toString(),
    };
    return Promise.resolve();
  }

  override async getFileUrl(fileId: string): Promise<string> {
    return Promise.resolve(`https://fake-telegram-file-url.com/${fileId}`);
  }

  override async send(
    message: string | import('../Sticker.js').Sticker,
    chatId: bigint,
  ): Promise<number> {
    this.sendCallArgs.push({ message, chatId });

    if (this.sendShouldThrow) {
      const error = this.sendError ?? new Error('Send failed');
      return Promise.reject(error);
    }

    const returnValue = this.sendReturnData.shift() ?? 123;
    return Promise.resolve(returnValue);
  }

  override async sendBotText(text: string, chatId: bigint): Promise<number> {
    this.sendBotTextCallArgs.push({ text, chatId });

    if (this.sendShouldThrow) {
      const error = this.sendError ?? new Error('Send failed');
      return Promise.reject(error);
    }

    const returnValue = this.sendReturnData.shift() ?? 123;
    return Promise.resolve(returnValue);
  }

  reset(): void {
    this.sendCallArgs = [];
    this.sendBotTextCallArgs = [];
    this.sendReturnData = [];
    this.sendShouldThrow = false;
    this.sendError = null;
    this.request = undefined;
    this.result = undefined;
  }
}
