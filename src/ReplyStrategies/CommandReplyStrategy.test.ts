import { describe, expect, mock, test } from 'bun:test';
import assert from 'node:assert/strict';

import { CommandService } from '../CommandService.js';
import { ConfigFake } from '../Fakes/ConfigFake.js';
import { MessageRepositoryFake } from '../Fakes/MessageRepositoryFake.js';
import { TelegramServiceFake } from '../Fakes/TelegramServiceFake.js';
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
      const config = new ConfigFake();
      const chatId = config.chatAllowlist.at(0);
      assert(chatId !== undefined);
      const message: TelegramMessageWithRelations = {
        ...new MessageRepositoryFake().addMessage({ text, chatId }),
        chat: {
          id: chatId,
          type: 'group',
          title: 'Test',
          firstName: null,
          lastName: null,
          username: null,
        },
        newChatMembers: [],
        telegramMessageId: 42,
        replyToMessage: null,
      };
      const replyBotText = mock<TelegramService['replyBotText']>(async () => 1);
      const telegram = new TelegramServiceFake();
      telegram.replyBotText = replyBotText;
      const strategy = new CommandReplyStrategy(new CommandService(), config, telegram);

      expect(strategy.willHandle({ ...message, chatId: -2n })).toBe(false);
      expect(strategy.willHandle(message)).toBe(true);
      await strategy.handle(message);

      expect(replyBotText).toHaveBeenCalledTimes(1);
      expect(replyBotText).toHaveBeenCalledWith(reply, message);
      const call = replyBotText.mock.calls.at(0);
      assert(call);
      expect(call[1]).toBe(message);
    },
  );
});
