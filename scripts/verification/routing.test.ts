import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';
import type { Session } from './session.js';

const bob = { userId: 3, firstName: 'Bob' };
const firstSticker = 'CAACAgQAAxkBAAEDe-9hHCedKTkqD5q28fNC_QPskmoeggACCQADGzHQB7YWKGObHwqcIAQ';

function scenario(name: string, run: (session: Session) => Promise<void>) {
  journey(
    name,
    async (launch) => {
      const session = await launch();
      await withSession(session, async () => {
        await run(session);
      });
    },
    30000,
  );
}

scenario(
  'the comment command and a bare mention both comment on the quoted text',
  async (session) => {
    await session.send({ ...bob, text: 'Riverside picnic' });
    await session.send({ text: 'Unrelated lunch' });
    await session.plan([{ chunks: ['Command'] }, { chunks: ['Bare mention'] }]);
    await session.send({ text: '/comment@TestBot', replyTo: 1 });
    await session.send({ text: '@TestBot', replyTo: 1 });

    const { turns, messages } = await session.inspect();
    expect(turns).toHaveLength(2);
    for (const turn of turns) {
      const last = JSON.stringify(turn.request.input.at(-1));
      expect(last).toContain('Riverside picnic');
      expect(last).not.toContain('@TestBot');
      expect(JSON.stringify(turn.request.input)).not.toContain('Unrelated lunch');
    }
    expect(messages.filter((m) => m.from.is_bot)).toMatchObject([
      { text: 'Command', reply_to_message: { message_id: 3 } },
      { text: 'Bare mention', reply_to_message: { message_id: 5 } },
    ]);
  },
);

scenario('a mention beats a nickname and a reply to the bot needs no mention', async (session) => {
  await session.plan([{ chunks: ['Mention'] }, { chunks: ['Follow up'] }, { chunks: ['Private'] }]);
  await session.send({ text: '@TestBot <Spitzname>' });
  await session.send({ ...bob, text: 'What else?', replyTo: 2 });
  await session.send({ chatId: 2, text: '@TestBot hello' });
  const { messages, turns } = await session.inspect();
  expect(turns).toHaveLength(3);
  expect(messages.filter((m) => m.from.is_bot)).toMatchObject([
    { chat: { id: -42 }, text: 'Mention', reply_to_message: { message_id: 1 } },
    { chat: { id: -42 }, text: 'Follow up', reply_to_message: { message_id: 3 } },
    { chat: { id: 2 }, text: 'Private', reply_to_message: { message_id: 1 } },
  ]);
});

scenario(
  'denied private and group chats cannot trigger commands, comments or mentions',
  async (session) => {
    for (const chatId of [-43, 3]) {
      await session.send({ ...bob, chatId, text: '/info@TestBot' });
      await session.send({ ...bob, chatId, text: '/comment@TestBot', replyTo: 1 });
      await session.send({ ...bob, chatId, text: '@TestBot', replyTo: 1 });
      await session.send({ ...bob, chatId, text: '@TestBot answer' });
    }
    const { messages, history, events, turns } = await session.inspect();
    expect(messages).toHaveLength(8);
    expect(history).toHaveLength(8);
    expect(events).toEqual([]);
    expect(turns).toEqual([]);
  },
);

scenario('repetition needs a second author and beats the nickname trigger', async (session) => {
  await session.send({ text: 'Echo' });
  await session.send({ text: 'Echo' });
  await session.send({ ...bob, text: 'Echo' });
  await session.random(0);
  await session.send({ text: '<Spitzname>' });
  await session.send({ ...bob, text: '<Spitzname>' });
  const { messages, events, turns } = await session.inspect();
  expect(turns).toEqual([]);
  expect(events.map((e) => e.method)).toEqual(['sendMessage', 'sendMessage', 'sendMessage']);
  expect(
    messages
      .filter((m) => m.from.is_bot)
      .map((m) => [m.message_id, m.text, m.reply_to_message?.message_id]),
  ).toEqual([
    [4, 'Echo', undefined],
    [6, 'Gummy Worm', 5],
    [8, '<Spitzname>', undefined],
  ]);
});

scenario(
  'random text wins over stickers only in allowed chats and both can stay silent',
  async (session) => {
    await session.random(0.75);
    await session.send({ text: 'Quiet morning' });
    await session.send({ chatId: -43, text: 'Quiet evening' });
    expect((await session.inspect()).events).toEqual([]);

    await session.random(0);
    await session.plan([{ chunks: ['Random answer'] }]);
    await session.send({ text: 'Afternoon' });
    await session.send({ chatId: -43, text: 'Midnight' });
    const { messages, turns } = await session.inspect();
    expect(turns).toHaveLength(1);
    expect(JSON.stringify(itemAt(turns, 0).request.input.at(-1))).toContain('Afternoon');
    expect(messages.filter((m) => m.from.is_bot)).toMatchObject([
      { chat: { id: -42 }, text: 'Random answer', reply_to_message: { message_id: 2 } },
      {
        chat: { id: -43 },
        sticker: { file_id: firstSticker },
        reply_to_message: { message_id: 2 },
      },
    ]);
  },
);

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
  },
  {
    name: 'a repeated sticker sends the same sticker',
    inputs: [{ sticker: 'plum' }, { ...bob, sticker: 'plum' }],
    expected: [{ method: 'sendSticker', payload: { chat_id: '-42', sticker: 'plum' } }],
  },
  {
    name: 'different stickers do not count as repetition',
    inputs: [{ sticker: 'apple' }, { ...bob, sticker: 'pear' }],
    expected: [],
  },
  {
    name: 'identical text in different groups does not count as repetition',
    inputs: [{ text: 'Echo' }, { ...bob, chatId: -43, text: 'Echo' }],
    expected: [],
  },
];

for (const { name, inputs, expected } of cases) {
  scenario(name, async (session) => {
    for (const input of inputs) await session.send(input);
    const { events, turns, history, messages } = await session.inspect();
    expect(turns).toEqual([]);
    expect(history).toHaveLength(inputs.length + events.length);
    expect(messages).toHaveLength(history.length);
    const requests = events.map(({ method, payload }) => ({ method, payload }));

    expect(requests).toEqual(expected);
  });
}

for (const [kind, draw] of [
  ['text', 0],
  ['sticker', 0.5],
] as const) {
  scenario('welcome each new member with ' + kind, async (session) => {
    await session.random(draw);

    await session.send({
      newMembers: [
        { id: 3, firstName: 'Bob' },
        { id: 4, firstName: 'Clara' },
      ],
    });
    const { messages, turns } = await session.inspect();
    expect(turns).toEqual([]);
    const replies = messages.filter((m) => m.from.is_bot);
    expect(replies.map((m) => m.reply_to_message?.message_id)).toEqual([1, 1]);
    if (kind === 'text') {
      expect(replies.map((m) => m.text)).toContainValues([
        'Ich grüsse Sie, Bob',
        'Ich grüsse Sie, Clara',
      ]);
    } else {
      expect(replies.map((m) => m.sticker?.file_id)).toEqual([firstSticker, firstSticker]);
    }
  });
}

journey('a mention still reaches a bot whose username contains underscores', async (launch) => {
  const session = await launch({ username: 'offline_fixture_bot' });
  await withSession(session, async () => {
    const text = '@offline_fixture_bot hello';
    await session.plan([{ chunks: ['Hello'] }]);
    await session.send({ text });
    const { messages, turns } = await session.inspect();
    expect(turns).toHaveLength(1);
    expect(messages.slice(1)).toMatchObject([
      { text: 'Hello', reply_to_message: { message_id: 1 } },
    ]);
  });
});
