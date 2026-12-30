import { spyOn } from 'bun:test';

import type * as Typegram from '@telegraf/types';
import { Telegraf } from 'telegraf';

export class TelegrafStub extends Telegraf {
  readonly callApi = spyOn(this.telegram, 'callApi').mockResolvedValue(true);
  get callApiCalls(): { apiMethod: string; payload: unknown }[] {
    return this.callApi.mock.calls.map(([apiMethod, payload]) => ({ apiMethod, payload }));
  }
  readonly sendMessageCalls: {
    chatId: string | number;
    text: string;
    options?: Parameters<Telegraf['telegram']['sendMessage']>[2];
  }[] = [];
  readonly sendMessageErrors: Error[] = [];

  constructor() {
    super('fake-token');
    const base = {
      message_id: 0,
      date: 0,
      chat: { id: 0, type: 'private', first_name: 'Test' },
    } as const;

    this.telegram.sendChatAction = async () => true;
    this.telegram.sendSticker = async (): Promise<Typegram.Message.StickerMessage> => ({
      ...base,
      sticker: {
        file_id: '',
        file_unique_id: '',
        type: 'regular',
        width: 0,
        height: 0,
        is_animated: false,
        is_video: false,
      },
    });
    this.telegram.sendMessage = async (chatId, text, options) => {
      if (typeof text !== 'string') throw new Error('Expected plain text');
      this.sendMessageCalls.push({ chatId, text, options });
      const error = this.sendMessageErrors.shift();
      if (error) throw error;
      return { ...base, text };
    };
    this.telegram.sendDice = async () => ({ ...base, dice: { emoji: '🎲', value: 1 } });
    this.telegram.sendPhoto = async () => ({ ...base, photo: [] });
    this.telegram.getFileLink = async () => new URL('https://fake-telegram-file-url.com/');
    this.telegram.getMyName = async () => ({ name: 'testbot' });
  }

  override launch(): Promise<void> {
    return Promise.resolve();
  }
}
