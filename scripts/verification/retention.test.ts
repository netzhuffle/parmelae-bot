import { expect } from 'bun:test';

import { journey } from './journey.js';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

journey(
  'daily cleanup forgets expired messages and replies at most once per chat',
  async (launch) => {
    const session = await launch();
    try {
      const first = 'First proposal for the next meeting. '.repeat(3);
      const second = 'Another proposal for the next meeting. '.repeat(3);
      const other = 'Another group is planning a retreat. '.repeat(3);
      const boundary = 'Proposal in the other discussion group. '.repeat(3);
      await session.send({ chatId: -42, text: first });
      await session.send({ chatId: -42, text: second });
      await session.send({ chatId: -44, text: 'Too short' });
      await session.send({ chatId: -44, text: other });

      // The session starts at 08:00 UTC. A zero draw schedules cleanup at 11:00.
      await session.advance(3 * hour);
      await session.send({ chatId: -44, text: boundary });
      await session.random(0);
      await session.advance(7 * day - 1);
      await session.random(0.75);
      await session.send({ chatId: -42, text: 'Recent' });
      const before = await session.inspect();
      expect(before.history.map((row) => row.text)).toEqual([
        first,
        second,
        'Too short',
        other,
        boundary,
        'Recent',
      ]);
      expect(before.turns).toEqual([]);

      await session.plan([
        { chunks: ['How did the meeting go?'] },
        { chunks: ['Did you book the retreat?'] },
      ]);
      await session.random(0);
      await session.advance(1);
      const after = await session.inspect();
      expect(after.history.map((row) => row.text)).toEqual([
        boundary,
        'Recent',
        'How did the meeting go?',
        'Did you book the retreat?',
      ]);
      expect(after.turns.map((turn) => turn.request.input.at(-1))).toMatchObject([
        { role: 'user', content: first },
        { role: 'user', content: other },
      ]);
      expect(after.messages.slice(0, before.messages.length)).toEqual(before.messages);
      expect(after.messages.slice(before.messages.length)).toMatchObject([
        {
          chat: { id: -42 },
          from: { is_bot: true },
          reply_to_message: { message_id: before.messages[0].message_id },
          text: 'How did the meeting go?',
        },
        {
          chat: { id: -44 },
          from: { is_bot: true },
          reply_to_message: { message_id: before.messages[3].message_id },
          text: 'Did you book the retreat?',
        },
      ]);

      // The message exactly seven days old now expires, but loses the reply draw.
      await session.random(0.75);
      await session.advance(day);
      const next = await session.inspect();
      expect(next.history.map((row) => row.text)).toEqual([
        'Recent',
        'How did the meeting go?',
        'Did you book the retreat?',
      ]);
      expect(next.messages).toEqual(after.messages);
      expect(next.turns).toEqual(after.turns);
    } finally {
      await session.close();
    }
  },
  30000,
);
