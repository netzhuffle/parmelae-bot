import { expect } from 'bun:test';

import { knownDefect } from './known-defect.js';

knownDefect(
  'restart with one second remaining must not deliver a reminder early',
  async (session) => {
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
    expect(after.messages.slice(0, before.messages.length)).toEqual(before.messages);
    await session.advance(1000);
    const due = await session.inspect();
    expect(due.reminders).toEqual([]);
    const sent = due.messages.slice(before.messages.length);
    expect(sent).toMatchObject([{ from: { is_bot: true }, chat: { id: -42 }, text: 'Leave now' }]);
    if (after.messages.length === before.messages.length) {
      expect(sent[0].date).toBe(start / 1000 + 60);
      return 'fixed';
    }
    expect(after.reminders).toEqual([]);
    expect(after.messages).toEqual(due.messages);
    expect(sent[0].date).toBe(start / 1000 + 59);
    return 'reproduced';
  },
);
