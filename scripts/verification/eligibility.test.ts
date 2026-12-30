import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';

journey(
  'conversation history retains 2,000 characters in storage but omits them from model input',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const included = 'a'.repeat(1999);
      const excluded = 'b'.repeat(2000);
      const question = '@TestBot what did I say?';
      await session.send({ text: included });
      await session.send({ text: excluded, replyTo: 1 });
      await session.plan([{ chunks: ['A lot of letters'] }]);
      await session.send({ text: question, replyTo: 2 });

      const { history, turns } = await session.inspect();
      expect(history.map((row) => row.text)).toEqual([
        included,
        excluded,
        question,
        'A lot of letters',
      ]);
      expect(itemAt(turns, 0).request.input.slice(1)).toMatchObject([
        { role: 'user', content: included },
        { role: 'user', content: question },
      ]);
    });
  },
);

journey(
  'the daily reply check skips denied chats, mentions, bot replies and texts of 2,000 characters',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const denied = 'Private discussion. '.repeat(6);
      const mention = '@TestBot ' + 'Any thoughts on our plan? '.repeat(5);
      const answer = 'I like the plan. '.repeat(7);
      const long = 'x'.repeat(2000);
      const eligible = 'y'.repeat(1999);
      await session.send({ chatId: -43, text: denied });
      await session.plan([{ chunks: [answer] }]);
      await session.send({ text: mention });
      await session.send({ text: long });
      await session.send({ chatId: -44, text: eligible });
      const before = await session.inspect();
      expect(before.history.map((row) => row.text)).toEqual([
        denied,
        mention,
        answer,
        long,
        eligible,
      ]);

      await session.plan([{ chunks: ['Any news?'] }]);
      await session.random(0);
      await session.advance((7 * 24 + 3) * 60 * 60 * 1000);
      const after = await session.inspect();
      expect(after.history.map((row) => row.text)).toEqual([
        ...before.history.map((row) => row.text),
        'Any news?',
      ]);
      expect(itemAt(after.turns, 1).request.input.at(-1)).toMatchObject({
        role: 'user',
        content: eligible,
      });
      expect(after.messages.slice(before.messages.length)).toMatchObject([
        { chat: { id: -44 }, reply_to_message: { message_id: 1 }, text: 'Any news?' },
      ]);
    });
  },
  30000,
);

journey(
  'switching identity affects one chat while switching model affects both',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([
        { tool: { name: 'identity-set', arguments: { identity: 'Emulator' } } },
        { tool: { name: 'gpt-model-set', arguments: { input: 'gpt-6.1-terra' } } },
        { chunks: ['Switched'] },
        { chunks: ['Emulator'] },
        { chunks: ['Schi Parmelä'] },
      ]);
      await session.send({ text: '@TestBot switch to Emulator and Terra' });
      await session.send({ text: '@TestBot who are you?' });
      await session.send({ chatId: -44, text: '@TestBot who are you?' });

      const { turns } = await session.inspect();
      expect(turns.slice(3).map(({ request }) => request.model)).toEqual([
        'gpt-6.1-terra',
        'gpt-6.1-terra',
      ]);
      const emulator = itemAt(turns, 3).request;
      const otherChat = itemAt(turns, 4).request;
      expect(itemAt(emulator.input, 0).content).toContain('Spiele-Emulator');
      expect(itemAt(otherChat.input, 0).content).toContain('Bundesrat Schi Parmelä');
    });
  },
);
