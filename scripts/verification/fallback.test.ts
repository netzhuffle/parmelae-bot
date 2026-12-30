import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';

journey('a blank model answer delivers and stores the fallback once', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.plan([{ chunks: ['   '] }]);
    await session.send({ text: '@TestBot hello' });
    const { messages, history } = await session.inspect();
    const fallback =
      'Ich habe gerade keine Antwort erzeugen können. Bitte versuchen Sie es noch einmal.';
    expect(messages.slice(1)).toMatchObject([
      { text: fallback, reply_to_message: { message_id: 1 } },
    ]);
    expect(history.slice(1)).toMatchObject([
      { text: fallback, replyToMessageId: itemAt(history, 0).id },
    ]);
  });
});

journey(
  'a draft parse rejection retries escaped text without a second final reply',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.reject({
        method: 'sendMessageDraft',
        code: 400,
        description: "Bad Request: can't parse entities",
      });
      await session.plan([{ chunks: ['Done!', ' Ready'], delays: [0, 100] }]);
      await session.send({ text: '@TestBot ready?' });
      await session.advance(30);
      const { events } = await session.inspect();
      expect(events.filter((e) => e.method === 'sendMessageDraft')).toMatchObject([
        { payload: { text: 'Done!' }, error: { error_code: 400 } },
        { payload: { text: 'Done\\!' } },
      ]);
      await session.advance(70);
      const { messages, history } = await session.inspect();
      expect(messages.slice(1)).toMatchObject([
        { text: 'Done! Ready', reply_to_message: { message_id: 1 } },
      ]);
      expect(history.slice(1)).toMatchObject([{ text: 'Done! Ready' }]);
    });
  },
);
