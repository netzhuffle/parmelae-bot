import { expect } from 'bun:test';

import { knownDefect } from './known-defect.js';
knownDefect('retrying a failed turn after scheduling delivers one reminder', async (session) => {
  const start = (await session.ready()).now;
  const schedule = { tool: { name: 'schedule-message', arguments: { input: '600,Meet Bob' } } };
  const question = '@TestBot remind us';
  const announcement = '[schedule-message: {input: 600,Meet Bob}]';
  const reminder = { chatId: '-42', fromId: '2', text: 'Meet Bob', sendAt: start + 600000 };
  await session.plan([schedule, { error: 'Request rejected' }, schedule, { chunks: ['Saved'] }]);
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
  await session.advance(600000);
  const delivered = await session.inspect();
  expect(delivered.reminders).toEqual([]);
  const deliveries = delivered.messages.slice(queued.messages.length);
  const sent = { chat: { id: -42 }, from: { is_bot: true }, text: 'Meet Bob' };
  if (queued.reminders.length === 1) {
    expect(queued.reminders).toEqual([reminder]);
    expect(deliveries).toMatchObject([sent]);
    return 'fixed';
  }

  expect(queued.reminders).toEqual([reminder, reminder]);
  expect(queued.messages.map((m) => m.text)).toEqual([
    question,
    announcement,
    announcement,
    'Saved',
  ]);
  expect(queued.messages[3].reply_to_message?.message_id).toBe(first.messages[0].message_id);
  expect(queued.turns).toHaveLength(4);
  expect(queued.turns[2].request.input).toEqual(first.turns[0].request.input);
  for (const [stored, turn, callId] of [
    [queued.history[1], queued.turns[1], 'call_1'],
    [queued.history[2], queued.turns[3], 'call_3'],
  ] as const) {
    expect(stored.toolMessages).toMatchObject([
      {
        messageId: stored.id,
        toolCallId: callId,
        text: expect.stringContaining('Successfully scheduled'),
      },
    ]);
    expect(turn.request.input.at(-1)).toMatchObject({
      type: 'function_call_output',
      call_id: callId,
      output: stored.toolMessages[0].text,
    });
  }
  expect(deliveries).toMatchObject([sent, sent]);
  expect(delivered.history.slice(queued.history.length)).toMatchObject([
    { chatId: '-42', text: 'Meet Bob' },
    { chatId: '-42', text: 'Meet Bob' },
  ]);
  return 'reproduced';
});

knownDefect('drafts after a tool contain only assistant text', async (session) => {
  await session.plan([
    { tool: { name: 'date-time', arguments: {} } },
    { chunks: ['It is', ' nine'], delays: [0, 50] },
  ]);
  await session.send({ text: '@TestBot time?' });
  await session.advance(30);
  const { events, history } = await session.inspect();
  const time = 'It is 1/1/2026, 9:00:00 AM local time in Switzerland.';
  expect(history[1].toolMessages).toMatchObject([{ toolCallId: 'call_1', text: time }]);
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
  try {
    expect(drafts).toMatchObject([{ payload: draft }]);
  } catch {
    expect(drafts).toMatchObject([
      {
        payload: { ...draft, text: time + draft.text },
        error: { error_code: 400, description: "Bad Request: can't parse entities" },
      },
      { payload: { ...draft, text: time.replace('.', '\\.') + draft.text }, response: true },
    ]);
    return 'reproduced';
  }
  return 'fixed';
});
