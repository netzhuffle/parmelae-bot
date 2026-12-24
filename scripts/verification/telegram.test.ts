import { expect, test } from 'bun:test';

import { Telegraf, TelegramError } from 'telegraf';

import { Telegram } from './telegram.js';

function setup() {
  const bot = new Telegraf('1:offline');
  const violations: string[] = [];
  const chat = new Telegram((detail) => violations.push(detail));
  chat.configureBot(bot, 'TestBot');
  return { bot, chat, violations };
}

test('Telegraf commands and replies share chat-local IDs across both API clients', async () => {
  const { bot, chat } = setup();
  bot.command('info', async (ctx) => {
    await ctx.sendChatAction('typing');
    await ctx.reply('Info', { reply_parameters: { message_id: ctx.message.message_id } });
  });
  chat.input({ chatId: -43, text: 'Other chat' });
  await bot.handleUpdate(chat.input({ text: '/info@TestBot' }));
  const followup = chat.input({ text: 'Thanks', replyTo: 2 });
  expect(followup.message.message_id).toBe(3);
  expect(followup.message.reply_to_message).toMatchObject({
    message_id: 2,
    from: { username: 'TestBot' },
    text: 'Info',
  });
  expect(followup.message.reply_to_message).toMatchObject({ reply_to_message: undefined });
  expect(chat.messages[2].reply_to_message).toMatchObject({
    message_id: 1,
    chat: { id: -42 },
    text: '/info@TestBot',
  });
  expect(chat.events.map((event) => event.method)).toEqual(['sendChatAction', 'sendMessage']);
  expect(await bot.telegram.getMe()).toMatchObject({ username: 'TestBot' });
});

test('a missing reply target is a Telegram rejection, an unsupported call fails verification', async () => {
  const { bot, chat, violations } = setup();
  chat.input({ chatId: -43, text: 'Other chat' });
  await expect(
    bot.telegram.sendMessage(-42, 'Reply', { reply_parameters: { message_id: 1 } }),
  ).rejects.toBeInstanceOf(TelegramError);
  expect(violations).toEqual([]);
  await expect(bot.telegram.getChat(-42)).rejects.toThrow('getChat');
  expect(violations).toEqual([expect.stringContaining('getChat')]);
  expect(chat.messages).toHaveLength(1);
});
