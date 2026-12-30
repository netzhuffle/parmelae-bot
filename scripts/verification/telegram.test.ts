import { expect, test } from 'bun:test';

import { Telegraf, TelegramError } from 'telegraf';

import { match } from './match.js';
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
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('getChat');
  expect(chat.messages).toHaveLength(1);
});

test('a Telegram-only parent keeps its bot identity across restart and replies', async () => {
  const { chat } = setup();
  const other = new Telegraf('1000001:offline');
  chat.configureBot(other, 'OtherBot');
  chat.seed({ text: 'Forgotten' }, 'OtherBot');
  chat.configureBot(new Telegraf('1:offline'), 'TestBot');
  chat.configureBot(other, 'OtherBot');
  expect(await other.telegram.getMe()).toMatchObject({ id: 1000001 });
  expect(chat.input({ text: 'Remember?', replyTo: 1 }).message.reply_to_message).toMatchObject({
    from: { username: 'OtherBot', id: 1000001, is_bot: true },
    text: 'Forgotten',
  });
  expect(await other.telegram.sendMessage(-42, 'Yes')).toMatchObject({
    message_id: 3,
    from: { username: 'OtherBot', id: 1000001 },
  });
  expect(() => chat.seed({ text: 'Unknown' }, 'MissingBot')).toThrow('MissingBot');
});

test('media files are available through Telegraf and unknown files are rejected', async () => {
  const { bot, chat, violations } = setup();
  chat.input({ photo: [{ fileId: 'lake', width: 100, height: 200 }], caption: 'Lake' });
  chat.input({ video: 'trip', thumbnail: 'still', caption: 'Trip' });
  chat.input({ videoNote: 'note', thumbnail: 'frame' });
  chat.input({ sticker: 'flower', thumbnail: 'bud' });
  const links = await Promise.all(
    ['lake', 'still', 'frame', 'bud'].map((id) => bot.telegram.getFileLink(id)),
  );
  expect(links.map((link) => link.pathname)).toEqual([
    '/file/bot1:offline/files/lake.jpg',
    '/file/bot1:offline/files/still.jpg',
    '/file/bot1:offline/files/frame.jpg',
    '/file/bot1:offline/files/bud.jpg',
  ]);
  await expect(bot.telegram.getFile('missing')).rejects.toBeInstanceOf(TelegramError);
  expect(chat.events.at(-1)).toMatchObject({
    method: 'getFile',
    payload: { file_id: 'missing' },
    error: { error_code: 400 },
  });
  expect(violations).toEqual([]);
});

test('membership, sticker replies, dice and image delivery share chat order', async () => {
  const { bot, chat } = setup();
  const event = chat.input({ newMembers: [{ id: 5, firstName: 'Max' }] });
  expect(event.message).toMatchObject({
    new_chat_members: [{ id: 5, first_name: 'Max', is_bot: false }],
  });
  await bot.telegram.sendSticker(-42, 'hello', { reply_parameters: { message_id: 1 } });
  await bot.telegram.sendDice(-42, { emoji: '🎯' });
  await bot.telegram.sendPhoto(-42, 'https://image.invalid/photo.jpg', { caption: 'Trail' });
  expect(chat.messages.slice(1)).toMatchObject([
    { message_id: 2, sticker: { file_id: 'hello' }, reply_to_message: { message_id: 1 } },
    { message_id: 3, dice: { emoji: '🎯', value: 4 } },
    { message_id: 4, photo: [{ file_id: match.any(String) }], caption: 'Trail' },
  ]);
  expect(chat.events.at(-1)?.payload).toMatchObject({ photo: 'https://image.invalid/photo.jpg' });
});

test('scripted rejections apply once, in order per method, and are retained without delivery', async () => {
  const { bot, chat, violations } = setup();
  chat.reject({ method: 'sendMessageDraft', code: 429, description: 'Throttled', retryAfter: 2 });
  chat.reject({
    method: 'sendMessage',
    code: 400,
    description: "Bad Request: can't parse entities",
  });
  chat.reject({ method: 'sendMessage', code: 403, description: 'Forbidden' });
  expect(() => chat.check()).toThrow('sendMessageDraft');
  await bot.telegram.sendChatAction(-42, 'typing');
  const draft = { chat_id: '-42', draft_id: 1, text: 'Hel' };
  await expect(
    bot.telegram.callApi('sendMessageDraft' as never, draft as never),
  ).rejects.toMatchObject({ response: { error_code: 429, parameters: { retry_after: 2 } } });
  await expect(bot.telegram.sendMessage(-42, 'Hello')).rejects.toThrow("can't parse entities");
  await expect(bot.telegram.sendMessage(-42, 'Hello')).rejects.toThrow('Forbidden');
  chat.check();
  expect(chat.messages).toHaveLength(0);
  expect(chat.events.map((event) => event.error?.error_code)).toEqual([undefined, 429, 400, 403]);
  expect(await bot.telegram.sendMessage(-42, 'Hello')).toMatchObject({ message_id: 1 });
  expect(violations).toEqual([]);
});

test('Telegram validates message lengths after parsing and entity ranges in UTF-16 units', async () => {
  const { bot, chat, violations } = setup();
  const options = { parse_mode: 'MarkdownV2' } as const;
  const escaped = '\\!'.repeat(4096);
  expect(await bot.telegram.sendMessage(-42, escaped, options)).toMatchObject({
    text: '!'.repeat(4096),
  });
  await expect(bot.telegram.sendMessage(-42, escaped + 'x', options)).rejects.toThrow('too long');
  await expect(bot.telegram.sendMessage(-42, '*Oops', options)).rejects.toThrow(
    "can't parse entities",
  );
  await expect(bot.telegram.sendMessage(-42, 'Oops!', options)).rejects.toThrow(
    "can't parse entities",
  );
  await expect(
    bot.telegram.sendMessage(-42, '😀ok', { entities: [{ type: 'bold', offset: 1, length: 1 }] }),
  ).rejects.toThrow("can't parse entities");
  await expect(
    bot.telegram.sendMessage(-42, 'ok', { entities: [{ type: 'bold', offset: 0, length: 3 }] }),
  ).rejects.toThrow("can't parse entities");
  expect(await bot.telegram.sendMessage(-42, '😀*ok*\\!', options)).toMatchObject({
    text: '😀ok!',
    entities: [{ type: 'bold', offset: 2, length: 2 }],
  });
  const draft = { chat_id: '-42', draft_id: 1, text: 'x'.repeat(4097) };
  await expect(bot.telegram.callApi('sendMessageDraft' as never, draft as never)).rejects.toThrow(
    'too long',
  );
  await expect(
    bot.telegram.sendPhoto(-42, 'https://image.invalid/', { caption: 'c'.repeat(1025) }),
  ).rejects.toThrow('too long');
  expect(chat.messages).toHaveLength(2);
  expect(violations).toEqual([]);
});
