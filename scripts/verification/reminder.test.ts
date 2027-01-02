import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { replay } from './replay.js';
import { withSession } from './session.js';

for (const [text, failed] of [
  ['/comment@TestBot', false],
  ['@TestBot', false],
  ['/comment@TestBot', true],
] as const) {
  const outcome = failed ? 'failure' : 'success';
  journey(`${text} schedules once for the requester on follow-up ${outcome}`, async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ userId: 3, firstName: 'Bob', text: 'Meet in ten minutes' });
      await session.plan([
        { tool: { name: 'schedule-message', arguments: { input: '600,Meeting' } } },
        failed ? { error: 'Request rejected' } : { chunks: ['Saved'] },
      ]);
      await session.send({ userId: 2, text, replyTo: 1 });
      if (failed) expect(await session.advance(30)).toEqual({ type: 'settled' });
      const { turns, reminders, messages, history } = await session.inspect();
      expect(turns).toHaveLength(2);
      expect(itemAt(turns, 0).request.input.at(-1)).toMatchObject({
        content: 'Meet in ten minutes',
      });
      expect(reminders).toMatchObject([{ chatId: '-42', fromId: '2', text: 'Meeting' }]);
      expect(messages.slice(2)).toMatchObject([
        { text: '[schedule-message: {input: 600,Meeting}]' },
        {
          text: failed ? 'Ich konnte keine Antwort erstellen.' : 'Saved',
          reply_to_message: { message_id: 2 },
        },
      ]);
      expect(history[2]).toMatchObject({
        messageAfterToolCallsId: failed ? null : itemAt(history, 3).id,
      });
    });
  });
}

journey(
  'a group reminder survives restart and fires once at its deadline',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const start = (await session.ready()).now;
      await session.send({ userId: 3, firstName: 'Bob', text: 'Meeting in ten minutes' });
      const args = { input: '600,Meet Bob' };
      await session.plan([
        { tool: { name: 'schedule-message', arguments: args } },
        { chunks: ['Reminder ', 'saved'] },
      ]);
      await session.send({ text: '@TestBot remind us' });
      const before = await session.inspect();
      const { turns, history, messages, reminders } = before;
      expect(turns).toHaveLength(2);
      const [initial, followUp] = turns;
      assert(initial && followUp);
      expect(initial.request.input.slice(-2)).toMatchObject([
        { role: 'user', content: 'Meeting in ten minutes' },
        { role: 'user', content: '@TestBot remind us' },
      ]);
      const [, , announcement, reply] = history;
      assert(announcement && reply);
      const result = itemAt(announcement.toolMessages, 0);
      expect(result).toMatchObject({
        messageId: announcement.id,
        toolCallId: 'call_1',
        text: match.stringContaining('Successfully scheduled'),
      });
      expect(announcement).toMatchObject({
        messageAfterToolCallsId: reply.id,
        toolCalls: [{ name: 'schedule-message', args, id: 'call_1' }],
      });
      expect(followUp.request.input).toMatchObject([
        ...initial.request.input,
        {
          type: 'function_call',
          name: 'schedule-message',
          arguments: JSON.stringify(args),
          call_id: 'call_1',
        },
        { type: 'function_call_output', call_id: 'call_1', output: result.text },
      ]);
      expect(messages.map((m) => m.text)).toEqual([
        'Meeting in ten minutes',
        '@TestBot remind us',
        '[schedule-message: {input: 600,Meet Bob}]',
        'Reminder saved',
      ]);
      const [, request, , confirmation] = messages;
      assert(request);
      expect(confirmation).toMatchObject({ reply_to_message: { message_id: request.message_id } });
      expect(reminders).toEqual([
        { chatId: '-42', fromId: '2', text: 'Meet Bob', sendAt: start + 600000 },
      ]);
      await session.restart();
      expect(await session.inspect()).toEqual(before);
      await session.advance(599999);
      expect((await session.inspect()).messages).toEqual(messages);
      await session.advance(1);
      const due = await session.inspect();
      expect(due.reminders).toEqual([]);
      expect(due.messages.slice(4)).toMatchObject([
        {
          text: 'Meet Bob',
          chat: { id: -42 },
          from: { is_bot: true },
          date: (start + 600000) / 1000,
        },
      ]);
      await session.advance(600000);
      expect((await session.inspect()).messages).toEqual(due.messages);
      const copy = await replay(session.evidenceDir, launch);
      expect(copy.state).toEqual(due);
      const fresh = await session.reset();
      await withSession(fresh, async () => {
        expect(fresh.id).not.toBe(session.id);
        expect((await fresh.ready()).now).toBe(start);
        expect(await fresh.inspect()).toMatchObject({
          messages: [],
          history: [],
          turns: [],
          reminders: [],
          events: [],
        });
      });
    });
  },
  30000,
);

journey('independent requests can schedule identical reminders', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const start = (await session.ready()).now;
    const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
    const saved = { chunks: ['Saved'] };
    await session.plan([schedule, saved, schedule, saved]);
    await session.send({ text: '@TestBot remind us' });
    await session.send({ text: '@TestBot remind us' });
    const queued = await session.inspect();
    const reminder = { chatId: '-42', fromId: '2', text: 'Meet Bob', sendAt: start + 600000 };
    const announcement = '[schedule-message: {input: 600,Meet Bob}]';
    expect(queued.messages.map((m) => m.text)).toEqual([
      '@TestBot remind us',
      announcement,
      'Saved',
      '@TestBot remind us',
      announcement,
      'Saved',
    ]);
    expect(queued.reminders).toEqual([reminder, reminder]);
    await session.advance(600000);
    const delivered = await session.inspect();
    const sent = { chat: { id: -42 }, from: { is_bot: true }, text: 'Meet Bob' };
    expect(delivered.messages.slice(queued.messages.length)).toMatchObject([sent, sent]);
    expect(delivered.reminders).toEqual([]);
  });
});

journey('a failed follow-up leaves one scheduled reminder for delivery', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const start = (await session.ready()).now;
    const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
    const question = '@TestBot remind us';
    const announcement = '[schedule-message: {input: 600,Meet Bob}]';
    const reminder = { chatId: '-42', fromId: '2', text: 'Meet Bob', sendAt: start + 600000 };
    await session.plan([schedule, { error: 'Request rejected' }]);
    expect(await session.send({ text: question })).toEqual({
      type: 'waiting',
      model: [],
      clock: [start + 30],
    });
    const first = await session.inspect();
    expect(first.messages.map((m) => m.text)).toEqual([question, announcement]);
    expect(first.reminders).toEqual([reminder]);
    expect(await session.advance(30)).toEqual({ type: 'settled' });
    const queued = await session.inspect();
    expect(queued.reminders).toEqual([reminder]);
    expect(queued.messages.map((m) => m.text)).toEqual([
      question,
      announcement,
      'Ich konnte keine Antwort erstellen.',
    ]);
    expect(queued.history).toHaveLength(3);
    const [, original] = first.history;
    const [, stored] = queued.history;
    assert(original && stored);
    expect(stored).toMatchObject({
      id: original.id,
      messageAfterToolCallsId: null,
      toolCalls: [{ id: 'call_1', name: 'schedule-message' }],
      toolMessages: [
        { toolCallId: 'call_1', text: match.stringContaining('Successfully scheduled') },
      ],
    });
    expect(queued.turns).toHaveLength(2);
    expect(queued.turns.at(-1)?.request.input.at(-1)).toMatchObject({
      type: 'function_call_output',
      call_id: 'call_1',
      output: itemAt(stored.toolMessages, 0).text,
    });
    expect(queued.messages.at(-1)).toMatchObject({
      text: 'Ich konnte keine Antwort erstellen.',
      reply_to_message: { message_id: 1 },
    });
    await session.advance(600000);
    const delivered = await session.inspect();
    expect(delivered.reminders).toEqual([]);
    const deliveries = delivered.messages.slice(queued.messages.length);
    const sent = { chat: { id: -42 }, from: { is_bot: true }, text: 'Meet Bob' };
    expect(deliveries).toMatchObject([sent]);
    expect(delivered.history.slice(queued.history.length)).toMatchObject([
      { chatId: '-42', text: 'Meet Bob' },
    ]);
  });
});

journey('a repeated scheduling call only suppresses the duplicate announcement', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
    const time = { tool: { name: 'date-time', arguments: {} } };
    await session.plan([
      schedule,
      time,
      schedule,
      { tool: { name: 'schedule-message', arguments: { input: '600,Meet Clara' } } },
      { chunks: ['Saved'] },
    ]);
    await session.send({ text: '@TestBot remind us' });
    expect(await session.advance(30)).toEqual({ type: 'settled' });
    const { messages, history, reminders, turns } = await session.inspect();
    expect(messages.map((m) => m.text)).toEqual([
      '@TestBot remind us',
      '[schedule-message: {input: 600,Meet Bob}]',
      '[date-time]',
      '[schedule-message: {input: 600,Meet Clara}]',
      'Saved',
    ]);
    expect(reminders.map((r) => r.text).toSorted()).toEqual(['Meet Bob', 'Meet Clara']);
    expect(history.slice(1, -1).map((m) => m.toolMessages.map((t) => t.toolCallId))).toEqual([
      ['call_1'],
      ['call_2'],
      ['call_4'],
    ]);
    const announcement = history[1];
    const reply = history[4];
    assert(announcement && reply);
    expect(announcement.messageAfterToolCallsId).toBe(reply.id);
    expect(itemAt(turns, 3).request.input.at(-1)).toMatchObject({
      type: 'function_call_output',
      call_id: 'call_3',
      output: itemAt(announcement.toolMessages, 0).text,
    });
  });
});

journey('restart with one second remaining must not deliver a reminder early', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const start = (await session.ready()).now;
    await session.plan([
      { tool: { name: 'schedule-message', arguments: { input: '60,Leave now' } } },
      { chunks: ['Scheduled'] },
    ]);
    await session.send({ text: '@TestBot remind me in a minute' });
    await session.advance(59000);
    const before = await session.inspect();
    expect(before.reminders).toEqual([
      { chatId: '-42', fromId: '2', text: 'Leave now', sendAt: start + 60000 },
    ]);
    await session.restart();
    const after = await session.inspect();
    expect(after.messages).toEqual(before.messages);
    expect(after.reminders).toEqual(before.reminders);
    await session.advance(1000);
    const due = await session.inspect();
    expect(due.reminders).toEqual([]);
    const sent = due.messages.slice(before.messages.length);
    expect(sent).toMatchObject([{ from: { is_bot: true }, chat: { id: -42 }, text: 'Leave now' }]);
    expect(sent[0]).toMatchObject({ date: start / 1000 + 60 });
  });
});

journey('parallel duplicates return both results and announce and deliver once', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const call = { name: 'schedule-message', arguments: { input: '600,Meet Bob' } };
    await session.plan([{ tool: [call, call] }, { chunks: ['Saved'] }]);
    await session.send({ text: '@TestBot remind us' });
    await session.advance(30);
    const { messages, history, turns, reminders } = await session.inspect();
    const outputs = itemAt(turns, 1).request.input.filter(
      (item) => item.type === 'function_call_output',
    );
    expect(outputs).toHaveLength(2);
    expect(outputs.map((item) => item.call_id)).toContainValues(['call_1', 'call_1_2']);
    const [first, second] = outputs;
    assert(first && second);
    const { output } = first;
    expect(output).toContain('Successfully scheduled');
    expect(second.output).toBe(output);
    expect(messages.map((message) => message.text)).toEqual([
      '@TestBot remind us',
      '[schedule-message: {input: 600,Meet Bob}]',
      'Saved',
    ]);
    expect(history).toHaveLength(3);
    const [, stored, reply] = history;
    assert(stored && reply);
    const id = itemAt(stored.toolMessages, 0).toolCallId;
    expect(['call_1', 'call_1_2']).toContain(id);
    expect(stored).toMatchObject({
      toolCalls: [{ id, name: call.name, args: call.arguments }],
      toolMessages: [{ toolCallId: id, text: output }],
      messageAfterToolCallsId: reply.id,
    });
    expect(reminders).toHaveLength(1);
    await session.advance(600000);
    const delivered = await session.inspect();
    expect(delivered.messages.slice(messages.length)).toMatchObject([{ text: 'Meet Bob' }]);
    expect(delivered.reminders).toEqual([]);
  });
});

journey('/comment schedules for the requester and announces once per comment', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const start = (await session.ready()).now;
    await session.send({ userId: 3, firstName: 'Bob', text: 'Meeting in ten minutes' });
    const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
    const saved = { chunks: ['Saved'] };
    await session.plan([
      schedule,
      { tool: { name: 'schedule-message', arguments: { input: '600, Meet Bob ' } } },
      saved,
      schedule,
      saved,
    ]);
    const comment = { text: '/comment@TestBot', replyTo: 1 };
    await session.send(comment);
    await session.send(comment);
    const { messages, reminders, turns } = await session.inspect();
    expect(itemAt(turns, 0).request.input.at(-1)).toMatchObject({
      content: 'Meeting in ten minutes',
    });
    const reminder = { chatId: '-42', fromId: '2', text: 'Meet Bob', sendAt: start + 600000 };
    expect(reminders).toEqual([reminder, reminder]);
    const text = '[schedule-message: {input: 600,Meet Bob}]';
    expect(messages.filter((message) => message.from.is_bot)).toMatchObject([
      { text },
      { text: 'Saved', reply_to_message: { message_id: 2 } },
      { text },
      { text: 'Saved', reply_to_message: { message_id: 5 } },
    ]);
  });
});

journey(
  'redelivering a request after restart keeps the original reminder deadline',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
      const saved = { chunks: ['Saved'] };
      await session.plan([schedule, saved, schedule, saved]);
      await session.send({ text: '@TestBot remind us' });
      const queued = await session.inspect();
      await session.advance(300000);
      await session.restart();
      await session.dispatch({ type: 'redeliver' });
      const repeated = await session.inspect();
      const announcement = itemAt(queued.history, 1);
      expect(repeated.reminders).toEqual(queued.reminders);
      expect(repeated.messages.slice(queued.messages.length)).toMatchObject([{ text: 'Saved' }]);
      expect(itemAt(repeated.turns, 3).request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        output: itemAt(announcement.toolMessages, 0).text,
      });
      await session.advance(300000);
      const delivered = await session.inspect();
      expect(delivered.messages.slice(repeated.messages.length)).toMatchObject([
        { text: 'Meet Bob' },
      ]);
      expect(delivered.reminders).toEqual([]);
    });
  },
);

journey('a repeated reminder in a mixed batch leaves the other tool in history', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const schedule = { name: 'schedule-message', arguments: { input: '600,Meet Bob' } };
    const time = { name: 'date-time', arguments: {} };
    await session.plan([{ tool: schedule }, { tool: [schedule, time] }, { chunks: ['Saved'] }]);
    await session.send({ text: '@TestBot remind us and tell us the time' });
    await session.advance(30);
    const { messages, history, reminders, turns } = await session.inspect();
    expect(reminders).toHaveLength(1);
    expect(messages.slice(1).map((row) => row.text)).toEqual([
      '[schedule-message: {input: 600,Meet Bob}]',
      '[date-time]',
      'Saved',
    ]);
    const [, reminder, clock, reply] = history;
    assert(reminder && clock && reply);
    expect(clock).toMatchObject({
      toolCalls: [{ id: 'call_2_2', name: 'date-time' }],
      toolMessages: [{ toolCallId: 'call_2_2' }],
      messageAfterToolCallsId: reply.id,
    });
    expect(itemAt(turns, 2).request.input.slice(-2)).toMatchObject([
      {
        type: 'function_call_output',
        call_id: 'call_2',
        output: itemAt(reminder.toolMessages, 0).text,
      },
      {
        type: 'function_call_output',
        call_id: 'call_2_2',
        output: itemAt(clock.toolMessages, 0).text,
      },
    ]);
  });
});
