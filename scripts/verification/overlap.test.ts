import { expect } from 'bun:test';
import { join } from 'node:path';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';

async function overlap(launch: typeof import('./session.js').launch) {
  const session = await launch();
  return withSession(session, async () => {
    await session.plan([{ hold: true }, { hold: true }]);
    const alice = '@TestBot Alice?';
    const bob = '@TestBot Bob?';
    const waiting = { type: 'waiting' as const, model: [1], clock: [] };
    expect(await session.send({ text: alice })).toEqual(waiting);
    expect(await session.send({ text: bob, userId: 3, firstName: 'Bob' })).toEqual({
      ...waiting,
      model: [1, 2],
    });
    const { turns, history } = await session.inspect();
    expect(turns).toHaveLength(2);
    expect(itemAt(turns, 0).request.input.slice(1)).toMatchObject([
      { role: 'user', content: alice },
    ]);
    expect(itemAt(turns, 1).request.input.slice(1)).toMatchObject([
      { role: 'user', content: alice },
      { role: 'user', content: bob },
    ]);
    expect(history).toMatchObject([
      { fromId: '2', text: alice },
      { fromId: '3', text: bob },
    ]);

    expect(await session.answer(2, { chunks: ['For Bob'] })).toEqual(waiting);
    const partial = await session.inspect();
    expect(partial.messages).toHaveLength(3);
    expect(partial.messages[2]).toMatchObject({
      text: 'For Bob',
      reply_to_message: { message_id: itemAt(partial.messages, 1).message_id },
    });
    expect(partial.history[2]).toMatchObject({
      text: 'For Bob',
      replyToMessageId: itemAt(history, 1).id,
    });
    expect(await session.answer(1, { chunks: ['For Alice'] })).toEqual({ type: 'settled' });
    const state = await session.inspect();
    expect(state.messages.slice(0, 3)).toEqual(partial.messages);
    expect(state.messages).toHaveLength(4);
    expect(state.messages[3]).toMatchObject({
      text: 'For Alice',
      reply_to_message: { message_id: itemAt(partial.messages, 0).message_id },
    });
    expect(state.history.slice(2)).toMatchObject([
      {
        text: 'For Bob',
        replyToMessageId: itemAt(history, 1).id,
        telegramMessageId: itemAt(state.messages, 2).message_id,
      },
      {
        text: 'For Alice',
        replyToMessageId: itemAt(history, 0).id,
        telegramMessageId: itemAt(state.messages, 3).message_id,
      },
    ]);
    return state;
  });
}

journey(
  'two installations reproduce the same group conversation with replies released in reverse order',
  async (launch) => {
    const first = await overlap(launch);
    expect(await overlap(launch)).toEqual(first);
  },
  30000,
);

journey(
  'a pending stream advances independently of a held response',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const { now } = await session.ready();
      await session.plan([{ hold: true }, { chunks: ['Later'], delays: [250] }]);
      await session.send({ text: '@TestBot hold' });
      const waiting = { type: 'waiting' as const, model: [1], clock: [now + 250] };
      expect(await session.send({ text: '@TestBot stream' })).toEqual(waiting);
      expect(await session.advance(249)).toEqual(waiting);
      expect((await session.inspect()).messages).toHaveLength(2);
      expect(await session.advance(1)).toEqual({ ...waiting, clock: [] });
      expect((await session.inspect()).messages[2]).toMatchObject({
        text: 'Later',
        reply_to_message: { message_id: 2 },
      });
      expect(await session.answer(1, { chunks: ['Done'] })).toEqual({ type: 'settled' });
    });
  },
  30000,
);

journey(
  'an unanswered scripted request fails teardown with the pending turn and state',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([{ hold: true }]);
      await session.send({ text: '@TestBot wait' });
      await expect(session.close()).rejects.toThrow('Unresolved work at close');
    });
    const lines = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
    expect(JSON.parse(lines.trim().split('\n').at(-1)!)).toMatchObject({
      type: 'failed',
      state: { progress: { type: 'waiting', model: [1] }, history: [{ text: '@TestBot wait' }] },
    });
  },
  30000,
);
