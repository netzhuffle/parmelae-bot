import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';

journey(
  'reply chains skip intervening messages and distinguish the responding bot',
  async (launch) => {
    const session = await launch({ secondaryBot: true });
    await withSession(session, async () => {
      await session.send({ text: 'Platform seven' }, 'OtherBot');
      await session.send({ userId: 3, firstName: 'Bob', text: 'The train is late' });
      await session.send({ chatId: -44, text: 'Secret in another chat' });
      await session.plan([{ chunks: ['Ten minutes'] }, { chunks: ['Still seven'] }]);
      await session.send({ text: '@TestBot how late?', replyTo: 2 });
      await session.send({ text: 'Unrelated aside' });
      await session.send({ userId: 3, firstName: 'Bob', text: 'Same platform?', replyTo: 4 });
      const { messages, history, turns } = await session.inspect();
      expect(messages).toMatchObject([
        { text: 'Platform seven', from: { username: 'OtherBot', is_bot: true } },
        { text: 'The train is late', from: { first_name: 'Bob' } },
        { text: 'Secret in another chat', chat: { id: -44 } },
        {
          text: '@TestBot how late?',
          from: { first_name: 'Alice' },
          reply_to_message: { message_id: 2 },
        },
        { text: 'Ten minutes', from: { username: 'TestBot' }, reply_to_message: { message_id: 3 } },
        { text: 'Unrelated aside' },
        { text: 'Same platform?', reply_to_message: { message_id: 4 } },
        { text: 'Still seven', from: { username: 'TestBot' }, reply_to_message: { message_id: 6 } },
      ]);
      expect(history).toMatchObject([
        { text: 'Platform seven', fromId: String(itemAt(messages, 0).from.id) },
        { text: 'The train is late', fromId: '3' },
        { text: 'Secret in another chat', chatId: '-44' },
        { text: '@TestBot how late?', fromId: '2', replyToMessageId: itemAt(history, 1).id },
        {
          text: 'Ten minutes',
          fromId: String(itemAt(messages, 4).from.id),
          replyToMessageId: itemAt(history, 3).id,
        },
        { text: 'Unrelated aside' },
        { text: 'Same platform?', fromId: '3', replyToMessageId: itemAt(history, 4).id },
        { text: 'Still seven', replyToMessageId: itemAt(history, 6).id },
      ]);
      const first = [
        { role: 'user', content: 'Platform seven' },
        { role: 'user', content: 'The train is late' },
        { role: 'user', content: '@TestBot how late?' },
      ];
      expect(turns.map((turn) => itemAt(turn.request.input, 0).role)).toEqual(['system', 'system']);
      expect(turns.map((turn) => turn.request.input.slice(1))).toMatchObject([
        first,
        [
          ...first,
          { role: 'assistant', content: 'Ten minutes' },
          { role: 'user', content: 'Same platform?' },
        ],
      ]);
    });
  },
);

journey('a Telegram reply can point to a parent absent from stored history', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.seed({ text: 'Forgotten question' }, 'TestBot');
    const before = await session.inspect();
    expect(before).toMatchObject({
      messages: [{ text: 'Forgotten question', from: { username: 'TestBot' } }],
      history: [],
      turns: [],
    });
    await session.plan([{ chunks: ['Please repeat'] }]);
    await session.send({ text: '@TestBot what did you ask?', replyTo: 1 });
    const { messages, history, turns } = await session.inspect();
    expect(itemAt(messages, 1).reply_to_message).toMatchObject({
      message_id: 1,
      text: 'Forgotten question',
    });
    expect(messages[2]).toMatchObject({
      text: 'Please repeat',
      reply_to_message: { message_id: 2 },
    });
    expect(history).toMatchObject([
      { telegramMessageId: 2, replyToMessageId: null },
      { telegramMessageId: 3, replyToMessageId: itemAt(history, 0).id },
    ]);
    expect(turns).toHaveLength(1);
    expect(itemAt(turns, 0).request.input.slice(1)).toMatchObject([
      { role: 'user', content: '@TestBot what did you ask?' },
    ]);
  });
});
