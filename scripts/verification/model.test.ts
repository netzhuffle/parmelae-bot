import { expect } from 'bun:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

import { journey } from './journey.js';
import { match } from './match.js';
import { snapshotSchema, receiptSchema } from './protocol.js';
import { withSession } from './session.js';

journey(
  'a mention sends the group context, instructions and tools to the selected model',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ text: 'Unrelated conversation', chatId: -43 });
      await session.send({ text: 'Meeting in Bern', userId: 3, firstName: 'Bob' });
      await session.plan([{ chunks: ['See you ', 'in Bern'] }]);
      await session.send({ text: '@TestBot where?' });
      const { messages, history, turns } = await session.inspect();

      expect(messages.map((m) => m.text)).toEqual([
        'Unrelated conversation',
        'Meeting in Bern',
        '@TestBot where?',
        'See you in Bern',
      ]);
      const [, , mention, reply] = messages;
      const [, , storedMention] = history;
      assert(mention && storedMention);
      expect(reply).toMatchObject({
        from: { is_bot: true },
        chat: { id: -42 },
        reply_to_message: { message_id: mention.message_id },
      });
      expect(history).toMatchObject([
        { chatId: '-43', text: 'Unrelated conversation' },
        { chatId: '-42', fromId: '3', text: 'Meeting in Bern' },
        { chatId: '-42', fromId: '2', text: '@TestBot where?' },
        {
          chatId: '-42',
          fromId: '1',
          text: 'See you in Bern',
          replyToMessageId: storedMention.id,
        },
      ]);
      expect(turns).toHaveLength(1);
      const [turn] = turns;
      assert(turn);
      const { model, input, tools } = turn.request;
      expect(model).toBe('gpt-6.2-sol');
      expect(input).toMatchObject([
        { role: 'system', content: match.stringContaining('Schweizer Bundesrat Schi Parmelä') },
        { role: 'user', content: 'Meeting in Bern' },
        { role: 'user', content: '@TestBot where?' },
      ]);
      expect(JSON.stringify(input)).not.toContain('Unrelated conversation');
      expect(tools.map((tool) => tool.name)).toContainValues([
        'date-time',
        'schedule-message',
        'identity-query',
      ]);
    });
  },
  30000,
);

const clock = { tool: { name: 'date-time', arguments: {} } };
const time = 'It is 1/1/2026, 9:00:00 AM local time in Switzerland.';

journey(
  'a date-time call links the announcement and result to the next turn and final reply',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([clock, { chunks: ['It is ', 'nine'] }]);
      await session.send({ text: '@TestBot time?' });
      const { messages, history, turns } = await session.inspect();
      const [question, announcement, reply] = messages;
      assert(question && announcement && reply);
      expect(messages).toMatchObject([
        { text: '@TestBot time?', from: { id: 2 } },
        { text: '[date-time]', from: { is_bot: true } },
        {
          text: 'It is nine',
          from: { is_bot: true },
          reply_to_message: { message_id: question.message_id },
        },
      ]);
      const transcript = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
      const calls = transcript
        .trim()
        .split('\n')
        .map((line) => receiptSchema.parse(JSON.parse(line)))
        .filter((event) => event.type === 'telegram' || event.type === 'model');
      expect(calls).toMatchObject([
        { type: 'telegram', event: { method: 'sendChatAction' } },
        { type: 'model', turn: { id: 1 } },
        { type: 'telegram', event: { method: 'sendMessage', payload: { text: '[date-time]' } } },
        { type: 'model', turn: { id: 2 } },
        { type: 'telegram', event: { method: 'sendMessage' } },
      ]);
      expect(history).toHaveLength(3);
      const [storedQuestion, storedAnnouncement, storedReply] = history;
      assert(storedQuestion && storedAnnouncement && storedReply);
      expect(storedAnnouncement).toMatchObject({
        telegramMessageId: announcement.message_id,
        toolCalls: [{ id: 'call_1', name: 'date-time', args: {} }],
        toolMessages: [{ messageId: storedAnnouncement.id, toolCallId: 'call_1', text: time }],
        messageAfterToolCallsId: storedReply.id,
      });
      expect(storedReply).toMatchObject({
        telegramMessageId: reply.message_id,
        text: 'It is nine',
        replyToMessageId: storedQuestion.id,
      });
      expect(turns).toHaveLength(2);
      const [initial, followUp] = turns;
      assert(initial && followUp);
      expect(initial.request.input.at(-1)).toMatchObject({
        role: 'user',
        content: '@TestBot time?',
      });
      expect(followUp.request.input).toMatchObject([
        ...initial.request.input,
        { type: 'function_call', name: 'date-time', call_id: 'call_1', arguments: '{}' },
        { type: 'function_call_output', call_id: 'call_1', output: time },
      ]);
    });
  },
  30000,
);

journey(
  'an unscripted turn after a tool retains the unanswered request and the result',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([clock]);
      await expect(session.send({ text: '@TestBot time?' })).rejects.toThrow(
        'Unexpected model request for turn 2',
      );
    });
    const log = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
    expect(log).toContain('"type":"function_call_output"');
    expect(log).toContain(time);
    expect(
      snapshotSchema.parse(await Bun.file(join(session.evidenceDir, 'state.json')).json()).turns,
    ).toHaveLength(2);
    expect(log).toContain('Unexpected model request for turn 2');
  },
  30000,
);

journey(
  'close diagnoses a missing tool turn',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([{ chunks: ['Finished early'] }, clock]);
      await session.send({ text: '@TestBot time?' });
      await expect(session.close()).rejects.toThrow(/Unused model response for turn 2.*date-time/);
    });
  },
  30000,
);

journey(
  'only explicit repeat and optional plans permit extra calls and unused responses',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([{ chunks: ['Here'], repeat: true }]);
      await session.send({ text: '@TestBot hello' });
      await session.send({ text: '@TestBot again' });
      expect((await session.inspect()).messages.map((m) => m.text)).toEqual([
        '@TestBot hello',
        'Here',
        '@TestBot again',
        'Here',
      ]);
      await session.plan([{ chunks: ['Optional'], optional: true }]);
    });
  },
  30000,
);

journey('an assertion failure survives an unused planned response at teardown', async (launch) => {
  const session = await launch();
  await expect(
    withSession(session, async () => {
      await session.plan([{ chunks: ['Unused'] }]);
      throw new Error('First divergence');
    }),
  ).rejects.toThrow('First divergence');
  const log = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
  expect(log).toContain('Unused model response');
});
