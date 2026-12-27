import { describe, expect, mock, test } from 'bun:test';

import { CommandService } from '../CommandService.js';
import type { Config } from '../Config.js';
import type { TelegramMessageWithRelations } from '../Repositories/Types.js';
import type { TelegramService } from '../TelegramService.js';
import { CommandReplyStrategy } from './CommandReplyStrategy.js';

describe('CommandReplyStrategy', () => {
  test.each([
    [
      '/info@TestBot',
      'Sie können mich nach dem aktuellen Status von Minecraft fragen oder mich bitten, Skycreate zu starten, zu stoppen oder zu backuppen.',
    ],
    ['/unknown@TestBot', 'Dieses Kommando ist unbekannt. Ich weiss nicht, was ich tun soll.'],
  ])(
    'replies to %s in an allowlisted chat and declines it in a denied chat',
    async (text, reply) => {
      const message = {
        chatId: -1n,
        telegramMessageId: 42,
        text,
        replyToMessage: null,
      } as TelegramMessageWithRelations;
      const replyBotText = mock<TelegramService['replyBotText']>(async () => 1);
      const strategy = new CommandReplyStrategy(
        new CommandService(),
        { chatAllowlist: [message.chatId] } as unknown as Config,
        { replyBotText } as unknown as TelegramService,
      );

      expect(strategy.willHandle({ ...message, chatId: -2n })).toBe(false);
      expect(strategy.willHandle(message)).toBe(true);
      await strategy.handle(message);

      expect(replyBotText).toHaveBeenCalledTimes(1);
      expect(replyBotText).toHaveBeenCalledWith(reply, message);
      expect(replyBotText.mock.calls[0][1]).toBe(message);
    },
  );
});
