import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';

import { applyPendingMigrations } from '../Deploy/DatabaseMigrator.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { MessageRepository } from '../Repositories/MessageRepository.js';
import { InvalidReminder, ReminderService } from './ReminderService.js';

const epoch = Date.UTC(2026, 11, 27, 8);
const day = 24 * 60 * 60 * 1000;
const week = 7 * day;
const input = { chatId: -42n, fromId: 31n, telegramMessageId: 3, seconds: 1, text: 'Meet Clara' };

class Clock {
  time = epoch;
  timers: { start: () => void; at: number }[] = [];
  tasks: Promise<unknown>[] = [];

  now(): number {
    return this.time;
  }

  schedule(start: () => void, delay: number): void {
    if (delay < 0 || delay > 2 ** 31 - 1) throw new RangeError('Timer delay is out of range');
    this.timers.push({ start, at: this.time + delay });
  }

  run(task: Promise<unknown>): void {
    this.tasks.push(task);
  }

  async advance(ms: number): Promise<void> {
    this.time += ms;
    const due = this.timers.filter(({ at }) => at <= this.time);
    this.timers = this.timers.filter(({ at }) => at > this.time);
    for (const { start } of due) start();
    await Promise.all(this.tasks.splice(0));
  }
}

let dir: string;
let databasePath: string;
let prisma: PrismaClient;
let clock: Clock;
let reminders: ReminderService;
let delivered: { text: string; chatId: bigint }[];

function connect() {
  return new PrismaClient({ adapter: new PrismaBunSQLite({ url: databasePath }) });
}

function recordDelivery(text: string, chatId: bigint) {
  delivered.push({ text, chatId });
  return Promise.resolve();
}

async function reopen(): Promise<void> {
  await prisma.$disconnect();
  prisma = connect();
  clock.timers = [];
  reminders = new ReminderService(prisma, clock, recordDelivery);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reminders-'));
  databasePath = join(dir, 'test.sqlite');
  await applyPendingMigrations({ databasePath });
  prisma = connect();
  await prisma.chat.create({ data: { id: input.chatId, type: 'group' } });
  await prisma.user.create({ data: { id: input.fromId, firstName: 'Alice', isBot: false } });
  clock = new Clock();
  delivered = [];
  reminders = new ReminderService(prisma, clock, recordDelivery);
});

afterEach(async () => {
  await prisma.$disconnect();
  await rm(dir, { recursive: true, force: true });
});

test('invalid requests never enter the delivery queue', async () => {
  const invalid = [
    { text: '   ' },
    { seconds: 0 },
    { seconds: -1 },
    { seconds: 1.5 },
    { seconds: 2 ** 53 },
  ];
  await Promise.all(
    invalid.map(async (value) => {
      await expect(reminders.schedule({ ...input, ...value })).rejects.toBeInstanceOf(
        InvalidReminder,
      );
    }),
  );
  expect(await prisma.scheduledMessage.count()).toBe(0);
  expect(clock.timers).toHaveLength(0);
});

test('concurrent and replayed duplicates keep the same deadline, queue row, and announcement claim', async () => {
  const [first, duplicate] = await Promise.all([
    reminders.schedule(input),
    reminders.schedule({ ...input, text: `  ${input.text}\n` }),
  ]);
  const { id, ...scheduled } = first;
  expect(id).toBeNumber();
  expect(scheduled).toEqual({ created: true, sendAt: new Date(epoch + 1000) });
  expect(duplicate).toEqual({ ...first, created: false });
  expect(clock.timers).toHaveLength(1);
  expect(await prisma.scheduledMessage.count()).toBe(1);
  expect(await prisma.scheduledMessage.findFirst()).toMatchObject({
    chatId: input.chatId,
    fromId: input.fromId,
    text: input.text,
    sendAt: first.sendAt,
  });

  await clock.advance(499);
  await reopen();
  await reminders.checkStartup();
  expect(clock.timers).toHaveLength(0);
  expect(await reminders.schedule(input)).toEqual({ ...first, created: false });
  const claims = await Promise.all([
    reminders.claimAnnouncement(first.id),
    reminders.claimAnnouncement(first.id),
  ]);
  expect(claims.toSorted()).toEqual([false, true]);
  await reopen();
  expect(await reminders.claimAnnouncement(first.id)).toBe(false);
  await reminders.releaseAnnouncement(first.id);
  expect(await reminders.claimAnnouncement(first.id)).toBe(true);

  await Promise.all([reminders.recover(), reminders.recover()]);
  expect(clock.timers).toHaveLength(1);
  await clock.advance(500);
  expect(delivered).toEqual([]);
  await clock.advance(1);
  expect(delivered).toEqual([{ chatId: input.chatId, text: input.text }]);
  expect(await prisma.scheduledMessage.count()).toBe(0);
  expect(await reminders.schedule(input)).toEqual({ ...first, created: false });
});

test('each request, chat, delay, or trimmed text starts a distinct reminder', async () => {
  await prisma.chat.create({ data: { id: -43n, type: 'group' } });
  const results = await Promise.all([
    reminders.schedule(input),
    reminders.schedule({ ...input, telegramMessageId: 4 }),
    reminders.schedule({ ...input, chatId: -43n }),
    reminders.schedule({ ...input, seconds: 2 }),
    reminders.schedule({ ...input, text: 'Meet Alice' }),
  ]);
  expect(results.every(({ created }) => created)).toBe(true);
  expect(new Set(results.map(({ id }) => id)).size).toBe(5);
  expect(clock.timers).toHaveLength(5);
  expect(await prisma.scheduledMessage.count()).toBe(5);
});

test('a rejected write rolls back its queue row and both callers can retry', async () => {
  using db = new Database(databasePath);
  db.exec(`CREATE TRIGGER reject_receipt BEFORE INSERT ON ReminderReceipt
    BEGIN SELECT RAISE(ABORT, 'Receipt write failed'); END;`);
  const [first, duplicate] = await Promise.allSettled([
    reminders.schedule(input),
    reminders.schedule(input),
  ]);
  expect(first.status).toBe('rejected');
  expect(duplicate).toEqual(first);
  expect(await prisma.scheduledMessage.count()).toBe(0);
  expect(await prisma.reminderReceipt.count()).toBe(0);
  expect(clock.timers).toHaveLength(0);

  db.exec('DROP TRIGGER reject_receipt');
  expect(await reminders.schedule(input)).toMatchObject({ created: true });
  expect(await prisma.scheduledMessage.count()).toBe(1);
  expect(clock.timers).toHaveLength(1);
});

test('overdue legacy rows deliver immediately and rejected deliveries remain recoverable', async () => {
  await prisma.scheduledMessage.create({
    data: {
      chatId: input.chatId,
      fromId: input.fromId,
      text: 'Legacy',
      sendAt: new Date(epoch - 1),
    },
  });
  reminders = new ReminderService(prisma, clock, async () => {
    throw new Error('Delivery outcome is unknown');
  });
  const receipt = await reminders.schedule(input);
  await expect(clock.advance(1000)).rejects.toThrow('Delivery outcome is unknown');
  expect(await prisma.scheduledMessage.count()).toBe(2);

  await reopen();
  await reminders.recover();
  await clock.advance(0);
  expect(delivered).toEqual([
    { chatId: input.chatId, text: 'Legacy' },
    { chatId: input.chatId, text: input.text },
  ]);
  expect(await prisma.scheduledMessage.count()).toBe(0);
  expect(await reminders.schedule(input)).toEqual({ ...receipt, created: false });
});

test('delivery starts the seven-day expiry and replay is accepted at the boundary', async () => {
  const receipt = await reminders.schedule(input);
  await reopen();
  clock.time += week;
  await reminders.recover();
  await clock.advance(0);
  expect(delivered).toEqual([{ chatId: input.chatId, text: input.text }]);
  await clock.advance(week - 1);
  expect(await reminders.schedule(input)).toEqual({ ...receipt, created: false });
  expect(await prisma.reminderReceipt.count()).toBe(1);
  await clock.advance(1);
  expect(await prisma.reminderReceipt.count()).toBe(0);
  expect(await reminders.claimAnnouncement(receipt.id)).toBe(false);
  const replacement = await reminders.schedule(input);
  const { id, ...scheduled } = replacement;
  expect(id).toBeNumber();
  expect(scheduled).toEqual({
    created: true,
    sendAt: new Date(epoch + 2 * week + 1000),
  });
  expect(replacement.id).not.toBe(receipt.id);
});

test('long delays stay pending through the platform timer limit', async () => {
  await reminders.schedule({ ...input, seconds: 2_147_484 });
  await clock.advance(2 ** 31 - 1);
  expect(delivered).toEqual([]);
  await clock.advance(352);
  expect(delivered).toEqual([]);
  await clock.advance(1);
  expect(delivered).toEqual([{ chatId: input.chatId, text: input.text }]);
});

test('deleting the queue row during a rollback preserves replay protection', async () => {
  const receipt = await reminders.schedule(input);
  expect(await reminders.claimAnnouncement(receipt.id)).toBe(true);
  await prisma.scheduledMessage.deleteMany();
  await reopen();
  await reminders.recover();
  await clock.advance(1000);
  expect(delivered).toEqual([]);
  expect(await reminders.schedule(input)).toEqual({ ...receipt, created: false });
  expect(await reminders.claimAnnouncement(receipt.id)).toBe(false);
  await clock.advance(week);
  expect(await prisma.reminderReceipt.count()).toBe(0);
});

test('expired receipts cannot suppress replay before physical cleanup runs', async () => {
  const receipt = await reminders.schedule(input);
  await clock.advance(1000);
  await reopen();
  clock.time += week;
  expect(await prisma.reminderReceipt.count()).toBe(1);
  expect(await reminders.claimAnnouncement(receipt.id)).toBe(false);
  const replacement = await reminders.schedule(input);
  expect(replacement.created).toBe(true);
  expect(replacement.id).not.toBe(receipt.id);
});

test('a crash after sending but before recording completion favors redelivery', async () => {
  const receipt = await reminders.schedule(input);
  using db = new Database(databasePath);
  db.exec(`CREATE TRIGGER reject_completion BEFORE DELETE ON ScheduledMessage
    BEGIN SELECT RAISE(ABORT, 'Completion failed'); END;`);
  await expect(clock.advance(1000)).rejects.toThrow();
  expect(delivered).toHaveLength(1);
  expect(await prisma.scheduledMessage.count()).toBe(1);
  expect(
    await prisma.reminderReceipt.findUniqueOrThrow({ where: { id: receipt.id } }),
  ).toMatchObject({
    deliveredAt: null,
  });

  db.exec('DROP TRIGGER reject_completion');
  await reopen();
  await reminders.recover();
  await clock.advance(0);
  expect(delivered).toEqual([
    { chatId: input.chatId, text: input.text },
    { chatId: input.chatId, text: input.text },
  ]);
  expect(await prisma.scheduledMessage.count()).toBe(0);
});

test('rolling back a queue write cannot undo concurrent announcement and old message claims', async () => {
  const oldMessage = await prisma.message.create({
    data: {
      chatId: input.chatId,
      fromId: input.fromId,
      text: 'Old message',
      sentAt: new Date(epoch - week - 1),
    },
  });
  const receipt = await reminders.schedule(input);
  const started = Promise.withResolvers<void>();
  const rollback = Promise.withResolvers<void>();
  const write = prisma.$transaction(async (tx) => {
    await tx.scheduledMessage.deleteMany();
    started.resolve();
    await rollback.promise;
    throw new Error('forced rollback');
  });
  await started.promise;
  const messages = new MessageRepository(prisma);
  const bounds = {
    initialStart: new Date(epoch - week - day),
    cutoff: new Date(epoch - week),
  };
  const batch = messages.claimOldMessagesForReply(bounds);
  const claim = reminders.claimAnnouncement(receipt.id);
  await new Promise<void>((resolve) => setImmediate(resolve));
  rollback.resolve();
  await expect(write).rejects.toThrow('forced rollback');
  expect(await batch).toMatchObject([{ id: oldMessage.id }]);
  expect(await messages.claimOldMessagesForReply(bounds)).toEqual([]);
  expect(await prisma.message.count()).toBe(1);
  expect(await claim).toBe(true);
  expect(await reminders.claimAnnouncement(receipt.id)).toBe(false);
});
