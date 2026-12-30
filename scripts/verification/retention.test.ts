import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

journey(
  'daily replies preserve history and consider each message once',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const first = 'First proposal for the next meeting. '.repeat(3);
      const second = 'Another proposal for the next meeting. '.repeat(3);
      const other = 'Another group is planning a retreat. '.repeat(3);
      const boundary = 'Proposal in the other discussion group. '.repeat(3);
      await session.send({ chatId: -42, text: first });
      await session.send({ chatId: -42, text: second });
      await session.send({ chatId: -44, text: 'Too short' });
      await session.send({ chatId: -44, text: other });

      const untilEleven = 3 * hour;
      await session.advance(untilEleven);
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
        ...before.history.map((row) => row.text),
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
          reply_to_message: { message_id: itemAt(before.messages, 0).message_id },
          text: 'How did the meeting go?',
        },
        {
          chat: { id: -44 },
          from: { is_bot: true },
          reply_to_message: { message_id: itemAt(before.messages, 3).message_id },
          text: 'Did you book the retreat?',
        },
      ]);

      await session.plan([{ chunks: ['What did the group decide?'] }]);
      await session.advance(day);
      const next = await session.inspect();
      expect(next.history.map((row) => row.text)).toEqual([
        ...after.history.map((row) => row.text),
        'What did the group decide?',
      ]);
      expect(next.messages.slice(after.messages.length)).toMatchObject([
        {
          chat: { id: -44 },
          reply_to_message: { message_id: itemAt(before.messages, 4).message_id },
          text: 'What did the group decide?',
        },
      ]);
      expect(
        next.turns.slice(after.turns.length).map((turn) => turn.request.input.at(-1)),
      ).toMatchObject([{ role: 'user', content: boundary }]);
    });
  },
  30000,
);
