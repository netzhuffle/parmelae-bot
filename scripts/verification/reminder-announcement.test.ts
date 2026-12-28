import { expect } from 'bun:test';

import { journey } from './journey.js';
import { withSession } from './session.js';

for (const { code, expected } of [
  { code: 403, expected: ['[schedule-message: {input: 60,Leave now}]', 'Saved'] },
  { code: 500, expected: ['Saved'] },
]) {
  journey(
    `replaying after Telegram ${code} keeps one reminder and retries only a rejected announcement`,
    async (launch) => {
      const session = await launch();
      await withSession(session, async () => {
        const schedule = {
          tool: { name: 'schedule-message', arguments: { input: '60,Leave now' } },
        };
        await session.reject({
          method: 'sendMessage',
          code,
          description: 'Announcement unavailable',
        });
        await session.plan([schedule, { chunks: ['Saved'], optional: true }]);
        await session.send({ text: '@TestBot remind me' });
        expect(await session.advance(30000)).toEqual({ type: 'settled' });
        const before = await session.inspect();
        expect(before.messages.slice(1).map((message) => message.text)).toEqual([
          code === 403 ? 'Saved' : 'Fehler: 500: Announcement unavailable',
        ]);
        expect(before.reminders).toHaveLength(1);
        expect(before.events.find((event) => event.error)).toMatchObject({
          method: 'sendMessage',
          error: { error_code: code },
        });

        await session.restart();
        await session.plan([schedule, { chunks: ['Saved'] }]);
        await session.dispatch({ type: 'redeliver' });
        const retry = await session.inspect();
        expect(retry.reminders).toEqual(before.reminders);
        expect(retry.messages.slice(before.messages.length).map((message) => message.text)).toEqual(
          expected,
        );

        await session.advance(60000);
        const due = await session.inspect();
        expect(due.messages.slice(retry.messages.length)).toMatchObject([{ text: 'Leave now' }]);
        expect(due.reminders).toEqual([]);
      });
    },
  );
}
