import { expect } from 'bun:test';

import { knownDefect } from './known-defect.js';
const bob = { userId: 3, firstName: 'Bob' };
const cases = [
  {
    name: 'a private sticker returns its ID in an allowed chat',
    inputs: [{ chatId: 2, sticker: 'apple' }],
    expected: [
      {
        method: 'sendMessage',
        payload: {
          chat_id: '2',
          text: 'Sticker file_id: apple',
          reply_parameters: { message_id: 1 },
        },
      },
    ],
    observed: [],
  },
  {
    name: 'a private sticker returns its ID outside the allowlist',
    inputs: [{ ...bob, chatId: 3, sticker: 'pear' }],
    expected: [
      {
        method: 'sendMessage',
        payload: {
          chat_id: '3',
          text: 'Sticker file_id: pear',
          reply_parameters: { message_id: 1 },
        },
      },
    ],
    observed: [],
  },
  {
    name: 'a repeated sticker sends the same sticker',
    inputs: [{ sticker: 'plum' }, { ...bob, sticker: 'plum' }],
    expected: [{ method: 'sendSticker', payload: { chat_id: '-42', sticker: 'plum' } }],
    observed: [{ method: 'sendMessage', payload: { chat_id: '-42', text: '[Sticker]' } }],
  },
  {
    name: 'different stickers do not count as repetition',
    inputs: [{ sticker: 'apple' }, { ...bob, sticker: 'pear' }],
    expected: [],
    observed: [{ method: 'sendMessage', payload: { chat_id: '-42', text: '[Sticker]' } }],
  },
  {
    name: 'identical text in different groups does not count as repetition',
    inputs: [{ text: 'Echo' }, { ...bob, chatId: -43, text: 'Echo' }],
    expected: [],
    observed: [{ method: 'sendMessage', payload: { chat_id: '-43', text: 'Echo' } }],
  },
];

for (const { name, inputs, expected, observed } of cases) {
  knownDefect(name, async (session) => {
    for (const input of inputs) await session.send(input);
    const { events, turns, history, messages } = await session.inspect();
    expect(turns).toEqual([]);
    expect(history).toHaveLength(inputs.length + events.length);
    expect(messages).toHaveLength(history.length);
    const requests = events.map(({ method, payload }) => ({ method, payload }));
    try {
      expect(requests).toEqual(expected);
    } catch {
      expect(requests).toEqual(observed);
      return 'reproduced';
    }
    return 'fixed';
  });
}

// The nested membership create in MessageRepository currently supplies a forbidden messageId.
for (const [kind, draw] of [
  ['text', 0],
  ['sticker', 0.5],
] as const) {
  knownDefect('welcome each new member with ' + kind, async (session) => {
    await session.random(draw);
    try {
      await session.send({
        newMembers: [
          { id: 3, firstName: 'Bob' },
          { id: 4, firstName: 'Clara' },
        ],
      });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !/PrismaClientValidationError:[\s\S]+newChatMembers:[\s\S]+Unknown argument `messageId`\./.test(
          error.message,
        )
      )
        throw error;
      return 'reproduced';
    }
    const { messages, turns } = await session.inspect();
    expect(turns).toEqual([]);
    const replies = messages.filter((m) => m.from.is_bot);
    expect(replies.map((m) => m.reply_to_message?.message_id)).toEqual([1, 1]);
    if (kind === 'text') {
      expect(replies.map((m) => m.text)).toEqual(
        expect.arrayContaining(['Ich grüsse Sie, Bob', 'Ich grüsse Sie, Clara']),
      );
    } else {
      const sticker = 'CAACAgQAAxkBAAEDe-9hHCedKTkqD5q28fNC_QPskmoeggACCQADGzHQB7YWKGObHwqcIAQ';
      expect(replies.map((m) => m.sticker?.file_id)).toEqual([sticker, sticker]);
    }
    return 'fixed';
  });
}

knownDefect(
  'a mention still reaches a bot whose username contains underscores',
  async (session) => {
    const text = '@offline_fixture_bot hello';
    await session.plan([{ chunks: ['Hello'], optional: true }]);
    await session.send({ text });
    const { messages, events, turns, history } = await session.inspect();
    if (turns.length === 1) {
      expect(messages.slice(1)).toMatchObject([
        { text: 'Hello', reply_to_message: { message_id: 1 } },
      ]);
      return 'fixed';
    }
    expect(messages).toMatchObject([{ text }]);
    expect(history).toMatchObject([{ text: '@offline\\_fixture\\_bot hello' }]);
    expect(turns).toEqual([]);
    expect(events).toEqual([]);
    return 'reproduced';
  },
  { username: 'offline_fixture_bot' },
);
