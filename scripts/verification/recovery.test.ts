import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';

journey(
  'an interrupted answer after a tool resets its draft and leaves another chat alone',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([
        { tool: { name: 'date-time', arguments: {} } },
        { hold: true },
        { chunks: ['Hello Bob'] },
      ]);
      const question = '@TestBot time?';
      expect(await session.send({ text: question })).toMatchObject({ type: 'waiting', model: [2] });
      const before = await session.inspect();
      expect(before.messages.map((m) => m.text)).toEqual([question, '[date-time]']);
      const [original] = before.messages;
      const [storedQuestion, announcement] = before.history;
      const [, interruptedTurn] = before.turns;
      assert(original && storedQuestion && announcement && interruptedTurn);
      const time = 'It is 1/1/2026, 9:00:00 AM local time in Switzerland.';
      expect(announcement.toolMessages).toMatchObject([
        { messageId: announcement.id, toolCallId: 'call_1', text: time },
      ]);
      expect(interruptedTurn.request.input.slice(-2)).toMatchObject([
        { type: 'function_call', name: 'date-time', call_id: 'call_1' },
        { type: 'function_call_output', call_id: 'call_1', output: time },
      ]);

      await session.send({ text: '@TestBot hello', firstName: 'Bob', userId: 3, chatId: -44 });
      const concurrent = await session.inspect();
      expect(concurrent.progress).toMatchObject({ type: 'waiting', model: [2] });
      const [, , bobQuestion] = concurrent.messages;
      const [, , bobTurn] = concurrent.turns;
      assert(bobQuestion && bobTurn);
      expect(concurrent.messages.slice(2)).toMatchObject([
        { chat: { id: -44 }, text: '@TestBot hello' },
        {
          chat: { id: -44 },
          text: 'Hello Bob',
          reply_to_message: { message_id: bobQuestion.message_id },
        },
      ]);
      expect(bobTurn.request.input.slice(1)).toMatchObject([
        { role: 'user', content: '@TestBot hello' },
      ]);

      await session.answer(2, {
        chunks: ['Temporary', ' fragment'],
        delays: [0, 100],
        interrupt: 'Stream interrupted',
      });
      await session.advance(30);
      const partial = await session.inspect();
      expect(partial.events.at(-1)).toMatchObject({
        method: 'sendMessageDraft',
        payload: { chat_id: '-42', draft_id: 1, text: match.stringContaining('Temporary') },
      });
      expect(partial.messages).toEqual(concurrent.messages);
      await session.advance(70);
      expect(await session.advance(60)).toEqual({ type: 'settled' });
      const { turns, messages, history, events } = await session.inspect();
      expect(turns).toHaveLength(3);
      expect(
        events.slice(partial.events.length).filter((e) => e.method === 'sendMessageDraft'),
      ).toMatchObject([
        { payload: { chat_id: '-42', draft_id: 1, text: 'Temporary fragment' } },
        { payload: { chat_id: '-42', draft_id: 1, text: '…' } },
      ]);
      expect(messages).toMatchObject([
        ...concurrent.messages,
        {
          chat: { id: -42 },
          text: 'Ich konnte keine Antwort erstellen.',
          reply_to_message: { message_id: original.message_id },
        },
      ]);
      expect(history).toMatchObject([
        ...concurrent.history,
        {
          chatId: '-42',
          text: 'Ich konnte keine Antwort erstellen.',
          replyToMessageId: storedQuestion.id,
        },
      ]);
    });
  },
);

journey(
  'malformed tool arguments reach the model without announcing or scheduling a reminder',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const args = { input: 123 };
      await session.plan([
        { tool: { name: 'schedule-message', arguments: args } },
        { chunks: ['Please specify a delay'] },
      ]);
      await session.send({ text: '@TestBot remind me' });
      const { messages, history, turns, reminders } = await session.inspect();
      expect(reminders).toEqual([]);
      expect(messages.map((m) => m.text)).toEqual(['@TestBot remind me', 'Please specify a delay']);
      expect(history).toHaveLength(2);
      const [question, reply] = history;
      assert(question);
      expect(reply).toMatchObject({
        text: 'Please specify a delay',
        replyToMessageId: question.id,
      });
      expect(turns).toHaveLength(2);
      const [, followUp] = turns;
      assert(followUp);
      expect(followUp.request.input.slice(-2)).toMatchObject([
        {
          type: 'function_call',
          name: 'schedule-message',
          call_id: 'call_1',
          arguments: '{"input":123}',
        },
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: match.stringContaining('Expected string, received number'),
        },
      ]);
    });
  },
);

journey('an unrepresentable deadline gives the model a recoverable error', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.plan([
      { tool: { name: 'schedule-message', arguments: { input: '9007199254740991,Meet Bob' } } },
      { chunks: ['Please choose a shorter delay'] },
    ]);
    await session.send({ text: '@TestBot remind me' });
    const { reminders, messages, turns } = await session.inspect();
    expect(reminders).toEqual([]);
    expect(messages.slice(1)).toMatchObject([{ text: 'Please choose a shorter delay' }]);
    expect(itemAt(turns, 1).request.input.at(-1)).toMatchObject({
      type: 'function_call_output',
      output: match.stringContaining('delay is too long'),
    });
  });
});

journey('a rejected request gives the sender one error', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.plan([
      { error: 'Invalid key demo-****-abcd. See https://diagnostic.example/request' },
    ]);
    const question = '@TestBot hello';
    const error = 'Ich konnte keine Antwort erstellen.';
    await session.send({ text: question });
    expect(await session.advance(30)).toEqual({ type: 'settled' });
    const { messages, history, turns, events } = await session.inspect();
    expect(turns).toHaveLength(1);
    expect(events.filter((e) => e.method === 'sendMessageDraft')).toMatchObject([
      { payload: { draft_id: 1, text: '…' } },
    ]);
    const [original] = messages;
    const [storedQuestion] = history;
    assert(original && storedQuestion);
    expect(messages).toMatchObject([
      { text: question },
      { text: error, reply_to_message: { message_id: original.message_id } },
    ]);
    expect(history).toMatchObject([
      { text: question },
      { text: error, replyToMessageId: storedQuestion.id },
    ]);
  });
});

journey('drafts after a tool contain only assistant text', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.plan([
      { tool: { name: 'date-time', arguments: {} } },
      { chunks: ['It is', ' nine'], delays: [0, 50] },
    ]);
    await session.send({ text: '@TestBot time?' });
    await session.advance(30);
    const { events, history } = await session.inspect();
    const time = 'It is 1/1/2026, 9:00:00 AM local time in Switzerland.';
    expect(history[1]).toMatchObject({ toolMessages: [{ toolCallId: 'call_1', text: time }] });
    expect(await session.advance(20)).toEqual({ type: 'settled' });
    const final = await session.inspect();
    expect(final.messages.map((m) => m.text)).toEqual([
      '@TestBot time?',
      '[date-time]',
      'It is nine',
    ]);
    const drafts = events.filter((e) => e.method === 'sendMessageDraft');
    expect(final.events.filter((e) => e.method === 'sendMessageDraft')).toEqual(drafts);
    const draft = { chat_id: '-42', draft_id: 1, text: 'It is' };
    expect(drafts).toMatchObject([{ payload: draft, response: true }]);
  });
});

journey('a failed follow-up leaves one intermediate answer in chat and history', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const question = '@TestBot check';
    await session.plan([
      { tool: { name: 'intermediate-answer', arguments: { input: 'Checking' } } },
      { error: 'Request rejected' },
    ]);
    await session.send({ text: question });
    expect(await session.advance(30)).toEqual({ type: 'settled' });
    const { messages, history, turns } = await session.inspect();
    expect(turns).toHaveLength(2);
    const expected = [question, 'Checking', 'Ich konnte keine Antwort erstellen.'];
    expect(messages.map((m) => m.text)).toEqual(expected);
    expect(history.map((m) => m.text)).toEqual(expected);
  });
});
