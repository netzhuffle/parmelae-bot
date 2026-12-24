import { expect } from 'bun:test';

import { journey } from './journey.js';
import { replay } from './replay.js';
import { withSession } from './session.js';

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
      expect(turns[0].request.input.slice(-2)).toMatchObject([
        { role: 'user', content: 'Meeting in ten minutes' },
        { role: 'user', content: '@TestBot remind us' },
      ]);
      const result = history[2].toolMessages[0];
      expect(result).toMatchObject({
        messageId: history[2].id,
        toolCallId: 'call_1',
        text: expect.stringContaining('Successfully scheduled'),
      });
      expect(history[2]).toMatchObject({
        messageAfterToolCallsId: history[3].id,
        toolCalls: [{ name: 'schedule-message', args, id: 'call_1' }],
      });
      expect(turns[1].request.input).toMatchObject([
        ...turns[0].request.input,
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
      expect(messages[3].reply_to_message?.message_id).toBe(messages[1].message_id);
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
      try {
        expect(fresh.id).not.toBe(session.id);
        expect((await fresh.ready()).now).toBe(start);
        expect(await fresh.inspect()).toMatchObject({
          messages: [],
          history: [],
          turns: [],
          reminders: [],
          events: [],
        });
      } finally {
        await fresh.close();
      }
    });
  },
  30000,
);
