import { expect } from 'bun:test';

import { journey } from './journey.js';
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
    expect(JSON.stringify(turns[0].request.input.at(-1))).toContain('Afternoon');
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
