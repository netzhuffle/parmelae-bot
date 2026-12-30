import { expect } from 'bun:test';
import { join } from 'node:path';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { snapshotSchema } from './protocol.js';
import { withSession } from './session.js';

const parseError = {
  method: 'sendMessage',
  code: 400,
  description: "Bad Request: can't parse entities",
} as const;

journey(
  'a rejected MarkdownV2 reply retries with escaped text and persists once',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.reject(parseError);
      await session.plan([{ chunks: ['Done!'] }]);
      await session.send({ text: '@TestBot ready?' });
      const { messages, history, events } = await session.inspect();
      const attempts = events.filter((event) => event.method === 'sendMessage');
      const options = {
        chat_id: '-42',
        parse_mode: 'MarkdownV2',
        reply_parameters: { message_id: 1 },
      };
      expect(attempts).toMatchObject([
        { payload: { ...options, text: 'Done!' }, error: { error_code: 400 } },
        { payload: { ...options, text: 'Done\\!' }, response: { message_id: 2 } },
      ]);
      expect(messages).toMatchObject([
        { message_id: 1, text: '@TestBot ready?' },
        { message_id: 2, text: 'Done!', reply_to_message: { message_id: 1 } },
      ]);
      expect(history).toMatchObject([
        { telegramMessageId: 1, text: '@TestBot ready?' },
        { telegramMessageId: 2, text: 'Done!', replyToMessageId: itemAt(history, 0).id },
      ]);
    });
  },
);

journey(
  'a draft rate limit suppresses subsequent drafts but allows one final delivery',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.reject({
        method: 'sendMessageDraft',
        code: 429,
        description: 'Slow down',
        retryAfter: 2,
      });
      await session.plan([{ chunks: ['One', ' two', ' three'], delays: [0, 40, 50] }]);
      await session.send({ text: '@TestBot count' });
      await session.advance(30);
      await session.advance(10);
      await session.advance(50);
      await session.advance(2100);
      const { messages, history, events } = await session.inspect();
      expect(events).toMatchObject([
        { method: 'sendChatAction' },
        {
          method: 'sendMessageDraft',
          payload: { text: 'One' },
          error: { error_code: 429, parameters: { retry_after: 2 } },
        },
        {
          method: 'sendMessage',
          payload: { text: 'One two three', reply_parameters: { message_id: 1 } },
        },
      ]);
      expect(messages.map((message) => message.text)).toEqual(['@TestBot count', 'One two three']);
      expect(history.map((message) => message.text)).toEqual(['@TestBot count', 'One two three']);
    });
  },
);

journey(
  'rejection of both final attempts leaves only the question in Telegram and storage',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.reject(parseError);
      await session.reject({ method: 'sendMessage', code: 403, description: 'Forbidden' });
      await session.plan([{ chunks: ['Done!'] }]);
      await expect(session.send({ text: '@TestBot ready?' })).rejects.toThrow('403: Forbidden');
    });
    const state = snapshotSchema.parse(
      await Bun.file(join(session.evidenceDir, 'state.json')).json(),
    );
    expect(state.events).toMatchObject([
      { method: 'sendChatAction' },
      { method: 'sendMessage', payload: { text: 'Done!' }, error: { error_code: 400 } },
      { method: 'sendMessage', payload: { text: 'Done\\!' }, error: { error_code: 403 } },
    ]);
    expect(state.messages).toMatchObject([{ message_id: 1, text: '@TestBot ready?' }]);
    expect(state.history).toMatchObject([{ telegramMessageId: 1, text: '@TestBot ready?' }]);
  },
);
