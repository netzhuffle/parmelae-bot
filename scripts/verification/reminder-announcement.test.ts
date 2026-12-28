import { expect } from 'bun:test';

import { journey } from './journey.js';
import { withSession } from './session.js';

const schedule = { tool: { name: 'schedule-message', arguments: { input: '60,Leave now' } } };
const announcement = '[schedule-message: {input: 60,Leave now}]';
const saved = { chunks: ['Saved'] };
const bob = { userId: 3, firstName: 'Bob', text: 'Leave in a minute' };
const comment = { text: '/comment@TestBot', replyTo: 1 };

for (const code of [403, 500]) {
  for (const input of [{ text: '@TestBot remind me' }, comment]) {
    journey(
      `replaying ${input.text} after Telegram ${code} keeps one reminder and retries only a rejected announcement`,
      async (launch) => {
        const session = await launch();
        await withSession(session, async () => {
          if ('replyTo' in input) await session.send(bob);
          await session.reject({
            method: 'sendMessage',
            code,
            description: 'Announcement unavailable',
          });
          await session.plan([schedule, { ...saved, optional: true }]);
          await session.send(input);
          expect(await session.advance(30000)).toEqual({ type: 'settled' });
          const before = await session.inspect();
          expect(
            before.messages.filter((message) => message.from.is_bot).map((message) => message.text),
          ).toEqual([code === 403 ? 'Saved' : 'Fehler: 500: Announcement unavailable']);
          expect(before.reminders).toHaveLength(1);
          expect(before.events.find((event) => event.error)).toMatchObject({
            method: 'sendMessage',
            payload: { text: announcement },
            error: { error_code: code },
          });

          await session.restart();
          await session.plan([schedule, saved]);
          await session.dispatch({ type: 'redeliver' });
          const retry = await session.inspect();
          expect(retry.reminders).toEqual(before.reminders);
          expect(
            retry.messages.slice(before.messages.length).map((message) => message.text),
          ).toEqual(code === 403 ? [announcement, 'Saved'] : ['Saved']);

          await session.advance(60000);
          const due = await session.inspect();
          expect(due.messages.slice(retry.messages.length)).toMatchObject([{ text: 'Leave now' }]);
          expect(due.reminders).toEqual([]);
        });
      },
    );
  }

  journey(
    `replaying /comment after Telegram ${code} on the final reply keeps the original announcement`,
    async (launch) => {
      const session = await launch();
      await withSession(session, async () => {
        const start = (await session.ready()).now;
        await session.send(bob);
        await session.plan([schedule, { hold: true }]);
        expect(await session.send(comment)).toMatchObject({ type: 'waiting', model: [2] });
        const description = 'Final reply unavailable';
        await session.reject({
          method: 'sendMessage',
          code,
          description,
          allowUpdateFailure: true,
        });
        await session.answer(2, saved);
        const failed = await session.inspect();
        expect(failed.messages.slice(2)).toMatchObject([{ text: announcement }]);
        expect(failed.events.filter((event) => event.error)).toMatchObject([
          {
            method: 'sendMessage',
            payload: { chat_id: '-42', reply_parameters: { message_id: 2 }, text: 'Saved' },
            error: { error_code: code, description },
          },
        ]);
        expect(failed.reminders).toEqual([
          { chatId: '-42', fromId: '2', text: 'Leave now', sendAt: start + 60000 },
        ]);

        await session.advance(30000);
        await session.restart();
        await session.plan([schedule, saved]);
        await session.dispatch({ type: 'redeliver' });
        const replayed = await session.inspect();
        expect(replayed.reminders).toEqual(failed.reminders);
        expect(replayed.messages.slice(failed.messages.length)).toMatchObject([
          { text: 'Saved', reply_to_message: { message_id: 2 } },
        ]);

        await session.advance(30000);
        const due = await session.inspect();
        expect(due.messages.slice(replayed.messages.length)).toMatchObject([{ text: 'Leave now' }]);
        expect(due.reminders).toEqual([]);
      });
    },
  );
}
