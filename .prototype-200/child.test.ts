import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { jest, spyOn, test } from 'bun:test';
import type { TelegramMessage } from '../src/Repositories/Types.ts';
import type { TelegrafStub } from '../src/Fakes/TelegrafStub.ts';
import { BotManagerFake } from '../src/Fakes/BotManagerFake.ts';
import { ConfigFake } from '../src/Fakes/ConfigFake.ts';
import { TelegramService as RuntimeTelegram } from '../src/TelegramService.ts';
import { ScheduledMessageService as RuntimeScheduled } from '../src/ScheduledMessageService.ts';
import { ScheduleMessageTool as RuntimeTool } from '../src/Tools/ScheduleMessageTool.ts';
import { RandomizedStickerReplyStrategy as RuntimeSticker } from '../src/ReplyStrategies/RandomizedStickerReplyStrategy.ts';
import { TelegramService as InjectedTelegram } from './injected/TelegramService.ts';
import { ScheduledMessageService as InjectedScheduled } from './injected/ScheduledMessageService.ts';
import { ScheduleMessageTool as InjectedTool } from './injected/Tools/ScheduleMessageTool.ts';
import { RandomizedStickerReplyStrategy as InjectedSticker } from './injected/ReplyStrategies/RandomizedStickerReplyStrategy.ts';
import { LocalControls, settle } from './controls.ts';
import { age, openDatabase } from './db.ts';
import { applyPendingMigrations } from '../src/Deploy/DatabaseMigrator.ts';
import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';
import { PrismaClient } from '../src/generated/prisma/client.ts';

const { EXP_PHASE: phase, EXP_MODE: mode, EXP_DB: storage, EXP_PATH: path,
  EXP_LABEL: label, EXP_SHIFT: shift } = process.env;
const epoch = 1_800_000_000_000 + Number(shift ?? 0);
const elapsed = (t: number) => t - epoch;
const realRandom = Math.random;
const log = (event: string, value: object) => console.log(JSON.stringify({label, mode, storage, phase, event, ...value}));

function fixtures(clock?: LocalControls) {
  const bots = new BotManagerFake(new ConfigFake());
  const stub = bots.getPrimaryBot() as unknown as TelegrafStub;
  const stickers: string[] = [];
  const sendSticker = stub.telegram.sendSticker;
  stub.telegram.sendSticker = (chatId, fileId, options) => {
    stickers.push(fileId);
    return sendSticker(chatId, fileId, options);
  };
  const stored = [];
  const messageService = {store: async (message: unknown) => (stored.push(message), {id: 1})};
  const telegram = clock
    ? new InjectedTelegram(bots, messageService as never, clock)
    : new RuntimeTelegram(bots, messageService as never);
  return { telegram, stub, stickers, stored };
}

test('disposable production-path experiment', async () => {
  assert(mode && storage && path && label);
  if (phase === 'stock-memory') {
    const migration = await applyPendingMigrations({databasePath: ':memory:', migrationsDir: 'prisma/migrations'});
    const client = new PrismaClient({adapter: new PrismaBunSQLite({url:':memory:'})});
    try {
      await client.scheduledMessage.count();
      assert.fail('Stock migration unexpectedly initialized Prisma memory connection');
    } catch (error) {
      assert.match(String(error), /does not exist|no such table/i);
      log('stock-memory-missing-table', {migrations: migration.applied.length, error: String(error)});
    } finally {
      await client.$disconnect();
    }
    return;
  }
  if (phase === 'same-process') {
    const aClock = new LocalControls(epoch);
    const bClock = new LocalControls(epoch + 10_000);
    const a = fixtures(aClock);
    const b = fixtures(bClock);
    aClock.samples.push(0);
    bClock.samples.push(0.99);
    const outcomes = [new InjectedSticker(a.telegram as never, aClock).willHandle(),
      new InjectedSticker(b.telegram as never, bClock).willHandle()];
    await Promise.all([a.telegram.createModelTextSession(1n).appendText('a'),
      b.telegram.createModelTextSession(2n).appendText('b')]);
    await aClock.advance(29);
    assert.deepEqual([a.stub.callApiCalls.length, b.stub.callApiCalls.length], [0, 0]);
    await aClock.advance(1);
    const injectedAtA = [a.stub.callApiCalls.length, b.stub.callApiCalls.length];
    assert.deepEqual(injectedAtA, [1, 0]);
    await aClock.advance(1);
    await bClock.advance(29);
    assert.deepEqual([a.stub.callApiCalls.length, b.stub.callApiCalls.length], [1, 0]);
    await bClock.advance(1);
    assert.deepEqual([a.stub.callApiCalls.length, b.stub.callApiCalls.length], [1, 1]);
    await bClock.advance(1);
    assert.deepEqual(outcomes, [true, false]);

    jest.useFakeTimers();
    jest.setSystemTime(new Date(epoch));
    const ra = fixtures();
    const rb = fixtures();
    const sharedRng = spyOn(Math, 'random').mockReturnValue(0);
    await Promise.all([ra.telegram.createModelTextSession(1n).appendText('a'),
      rb.telegram.createModelTextSession(2n).appendText('b')]);
    sharedRng.mockReturnValue(0.99);
    const runtimeOutcomes = [new RuntimeSticker(ra.telegram as never).willHandle(),
      new RuntimeSticker(rb.telegram as never).willHandle()];
    await jest.advanceTimersByTimeAsync(30);
    const runtimeAtA = [ra.stub.callApiCalls.length, rb.stub.callApiCalls.length];
    assert.deepEqual(runtimeAtA, [1, 1]);
    assert.deepEqual(runtimeOutcomes, [false, false]);
    sharedRng.mockRestore();
    jest.useRealTimers();
    log('same-process', {injectedAtA, outcomes, runtimeAtA, runtimeOutcomes});
    return;
  }

  const startup = Bun.nanoseconds();
  const db = await openDatabase(storage, path);
  const control = mode === 'injected' ? new LocalControls(epoch) : undefined;
  const {telegram, stub, stickers, stored} = fixtures(control);
  const readyMs = age(startup);
  if (process.env.EXP_BARRIER) {
    const barrier = process.env.EXP_BARRIER;
    const started = Bun.nanoseconds();
    await Bun.write(barrier + '/' + label, 'ready');
    while ((await readdir(barrier)).length !== 2) {
      if (age(started) > 3000) throw new Error('concurrent barrier timeout');
      await Bun.sleep(2);
    }
    log('overlap', {peersReady: 2});
  }
  const restore = control ? undefined : spyOn(Math, 'random');
  if (!control) {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(epoch));
  }
  assert.deepEqual(db.fkCheck, []);
  assert.equal(db.migrationCount.applied + db.migrationCount.skipped, 33);
  assert(db.schemaEntries > 10);
  log('ready', {rows: db.rows.map(row => ({text: row.text, sendAt: +row.sendAt, chatId: String(row.chatId), fromId: String(row.fromId)})),
    migrations: db.migrationCount, schemaHash: db.schemaHash, schemaEntries: db.schemaEntries, migrationMs: db.migrationMs,
    queryMs: db.queryMs, readyMs});

  const now = () => control ? control.now() : Date.now();
  const advance = async (ms: number) => {
    if (control) await control.advance(ms);
    else await jest.advanceTimersByTimeAsync(ms);
  };

  try {
    if (phase === 'bench' || phase === 'reset' || phase === 'after-delivery' || (phase === 'resume' && storage === 'memory')) {
      assert.deepEqual(db.rows, []);
      const [chats, users] = await Promise.all([db.prisma.chat.count(), db.prisma.user.count()]);
      const expectedRetained = Number(phase === 'after-delivery' && storage === 'file');
      assert.equal(chats, expectedRetained);
      assert.equal(users, expectedRetained);
      log('empty', {rows: db.rows.length, chats, users});
      return;
    }

    const scheduled = control
      ? new InjectedScheduled(db.repository, telegram as never, control)
      : new RuntimeScheduled(db.repository, telegram as never);

    if (phase === 'seed') {
      assert.deepEqual(db.rows, []);
      await db.prisma.chat.create({data: {id: 123n, type: 'private'}});
      await db.prisma.user.create({data: {id: 456n, firstName: 'Synthetic', isBot: false}});
      const scheduleTool = control
        ? new InjectedTool(db.repository, scheduled as never, 123n, 456n, control)
        : new RuntimeTool(db.repository, scheduled as never, 123n, 456n);
      const announcement = await scheduleTool.invoke('5, Reminder ' + label);
      const rows = await db.repository.retrieveAll();
      assert.match(announcement, /^Successfully scheduled message/);
      assert.equal(rows.length, 1);
      assert.equal(+rows[0].sendAt, epoch + 5000);
      assert.deepEqual(stub.sendMessageCalls, []);
      log('seeded', {text: rows[0].text, elapsedMs: elapsed(+rows[0].sendAt),
        scheduledAtMatchesVirtualClock: +rows[0].scheduledAt === epoch,
        sent: stub.sendMessageCalls.length});
      if (storage === 'file') return;
    }

    if (phase === 'near-due') {
      await advance(4000);
      assert.equal(db.rows.length, 1);
      await scheduled.schedule();
      await settle();
      assert.equal(stub.sendMessageCalls.length, 1);
      assert.equal((await db.repository.retrieveAll()).length, 0);
      log('near-due-early-delivery', {dueInMs: 1000, elapsedMs: elapsed(now()), sends: 1});
      return;
    }

    if (phase === 'resume') {
      assert.equal(db.rows.length, 1);
      assert.equal(db.rows[0].text, 'Reminder ' + label);
      assert.equal(db.rows[0].chatId, 123n);
      assert.equal(db.rows[0].fromId, 456n);
      const [chat, from] = await Promise.all([
        db.prisma.chat.findUnique({where: {id: 123n}}),
        db.prisma.user.findUnique({where: {id: 456n}}),
      ]);
      assert.equal(chat?.type, 'private');
      assert.equal(from?.firstName, 'Synthetic');
      assert.equal(+db.rows[0].sendAt, epoch + 5000);
      await scheduled.schedule();
    }

    const strategy = control
      ? new InjectedSticker(telegram as never, control)
      : new RuntimeSticker(telegram as never);
    const choose = async (roll: number) => {
      if (control) control.samples.push(roll, ...(roll === 0 ? [0.7] : []));
      else {
        restore!.mockReturnValueOnce(roll);
        if (roll === 0) restore!.mockReturnValueOnce(0.7);
      }
      const handled = strategy.willHandle();
      if (handled) await strategy.handle({chatId: 123n, telegramMessageId: 789} as TelegramMessage);
      return handled;
    };
    const rolls = label.endsWith('B') ? [0.999, 0] : [0, 0.999];
    const outcomes = [await choose(rolls[0]), await choose(rolls[1])];
    assert.deepEqual(outcomes, rolls.map(roll => roll === 0));
    assert.equal(stickers.length, 1);
    assert.match(stickers[0], /GzHQB5xKfg/);
    assert.equal(stored.length, 1);
    log('random', {rolls, outcomes, stickerIndex: 4, stickerSends: stickers.length});

    const draft = telegram.createModelTextSession(123n);
    await draft.appendText('Draft ' + label);
    for (const [increment, expected] of [[29, 0], [1, 1], [1, 1]]) {
      await advance(increment);
      assert.equal(stub.callApiCalls.length, expected);
      if (expected) assert.equal((stub.callApiCalls[0].payload as {text: string}).text, 'Draft ' + label);
      log('draft-deadline', {elapsedMs: elapsed(now()), drafts: stub.callApiCalls.length});
    }
    for (const [target, expected] of [[4999, 0], [5000, 1], [5001, 1]]) {
      await advance(target - elapsed(now()));
      await settle();
      assert.equal(stub.sendMessageCalls.length, expected);
      const rows = await db.repository.retrieveAll();
      // Completion is observable through the production repository, whose delete is queued after send.
      assert.equal(rows.length, 1 - expected);
      if (expected) assert.equal(stub.sendMessageCalls[0].text, 'Reminder ' + label);
      log('reminder-deadline', {elapsedMs: elapsed(now()), sends: stub.sendMessageCalls.length, rows: rows.length});
    }
  } finally {
    if (!control) jest.useRealTimers();
    restore?.mockRestore();
    assert.equal(Math.random, realRandom);
    await db.prisma.$disconnect();
  }
}, 15000);
