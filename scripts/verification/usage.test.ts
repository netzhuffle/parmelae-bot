import { Database } from 'bun:sqlite';
import { expect } from 'bun:test';
import { join } from 'node:path';

import { readInstallation } from './evidence.js';
import { journey } from './journey.js';
import { withSession } from './session.js';
import { storedUsage } from './usage.js';

journey(
  'a replay adds direct spend to the requester even when the quoted author differs',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ text: 'Proposal', userId: 3, firstName: 'Bob' });
      expect(await storedUsage(session)).toEqual([]);
      await session.plan([{ chunks: ['First'] }, { chunks: ['Second'] }]);
      await session.send({ text: '/comment@TestBot', replyTo: 1 });
      expect(await storedUsage(session)).toMatchObject([
        { recordedAt: '2026-01-01T08:00:00.000Z' },
      ]);
      await session.restart();
      await session.advance(123);
      await session.dispatch({ type: 'redeliver' });
      expect(await storedUsage(session)).toMatchObject([
        {
          messageId: 2n,
          fromId: 2n,
          kind: 'DIRECT',
          recordedAt: '2026-01-01T08:00:00.123Z',
          inputTokens: 10n,
          outputTokens: 2n,
          costNanodollars: 50_600n,
        },
      ]);
    });
  },
);

journey(
  'concurrent direct and spontaneous replies keep separate owners through nested calls',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.plan([
        { hold: true },
        { tool: { name: 'date-time', arguments: {} } },
        { chunks: ['For Bob'] },
      ]);
      await session.send({ text: '@TestBot Alice?' });
      await session.random(0);
      await session.send({ text: 'What time is it?', userId: 3, firstName: 'Bob' });
      await session.answer(1, { chunks: ['For Alice'] });
      expect(await storedUsage(session)).toMatchObject([
        { messageId: 1n, fromId: 2n, kind: 'DIRECT', costNanodollars: 25_300n },
        { messageId: 2n, fromId: 3n, kind: 'INDIRECT', costNanodollars: 50_600n },
      ]);
    });
  },
);

journey('a reply to Parmelae can also incur indirect spend a week later', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.send({ text: 'How is the plan going?' }, 'TestBot');
    await session.plan([{ chunks: ['Thanks'] }, { chunks: ['Any updates?'] }]);
    await session.send({
      text: 'Here is my proposal for the next meeting. '.repeat(3),
      replyTo: 1,
    });
    await session.random(0);
    await session.advance((7 * 24 + 3) * 60 * 60 * 1000);
    expect(await storedUsage(session)).toMatchObject([
      {
        messageId: 2n,
        fromId: 2n,
        kind: 'DIRECT',
        recordedAt: '2026-01-01T08:00:00.000Z',
        costNanodollars: 25_300n,
      },
      {
        messageId: 2n,
        fromId: 2n,
        kind: 'INDIRECT',
        recordedAt: '2026-01-08T11:00:00.000Z',
        costNanodollars: 25_300n,
      },
    ]);
  });
});

journey('only the primary bot is excluded from generation', async (launch) => {
  const session = await launch({ secondaryBot: true });
  await withSession(session, async () => {
    await session.send({ text: '@TestBot Hello?' }, 'TestBot');
    expect((await session.inspect()).turns).toEqual([]);
    await session.plan([{ chunks: ['Hello'] }]);
    await session.send({ text: '@TestBot Anyone here?' }, 'OtherBot');
    expect(await storedUsage(session)).toMatchObject([
      { messageId: 2n, fromId: 1_000_001n, kind: 'DIRECT' },
    ]);
  });
});

journey('a storage failure is logged and still delivers the generated reply', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const { scratch } = await readInstallation(session.evidenceDir);
    using db = new Database(join(scratch, 'chat.db'));
    db.run(
      "CREATE TRIGGER reject_spend BEFORE INSERT ON MessageUsage BEGIN SELECT RAISE(ABORT,'storage unavailable'); END",
    );
    await session.plan([{ chunks: ['Delivered'] }]);
    await session.send({ text: '@TestBot Are you there?' });
    expect((await session.inspect()).messages.at(-1)?.text).toBe('Delivered');
    expect(await storedUsage(session)).toEqual([]);
    expect(await Bun.file(join(session.evidenceDir, 'worker.log')).text()).toContain(
      'Failed to record OpenAI usage',
    );
  });
});
