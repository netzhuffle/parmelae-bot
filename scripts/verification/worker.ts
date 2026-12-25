import assert from 'node:assert/strict';

import { defaults } from './defaults.js';
import { installIsolation } from './isolation.js';
import type { Action, Receipt } from './protocol.js';

const writeReceiptLine = console.log.bind(console);
console.log = console.info = console.debug = console.error;

function report(receipt: Receipt) {
  writeReceiptLine(JSON.stringify(receipt));
}

let failure: PromiseWithResolvers<never> | undefined;
function fail(detail: string) {
  if (failure) {
    failure.reject(new Error(detail));
    return;
  }
  process.exitCode = 1;
  report({ type: 'failed', detail });
}

installIsolation(fail);
const sessionId = Bun.env.VERIFICATION_ID ?? '';
assert(
  sessionId && Bun.env.TMPDIR && Bun.env.DATABASE_URL === 'file:' + Bun.env.TMPDIR + '/chat.db',
);

const { jest } = await import('bun:test');
jest.useFakeTimers();
jest.setSystemTime(new Date(defaults.now));
const { actionSchema } = await import('./protocol.js');
const { Tasks } = await import('./progress.js');
const tasks = new Tasks();
const { Model } = await import('./model.js');
const model = new Model(
  (turn) => report({ type: 'model', turn }),
  (id) => tasks.hold(id),
  fail,
);
globalThis.fetch = Object.assign(model.fetch, { preconnect: globalThis.fetch.preconnect });
const { Telegram } = await import('./telegram.js');
const { applyPendingMigrations } = await import('../../src/Deploy/DatabaseMigrator.js');
const { createApplication } = await import('../../src/Application.js');

await applyPendingMigrations();
const telegram = new Telegram(fail);
let draw = defaults.draw;
async function start() {
  const application = await createApplication({
    configureBot: telegram.configureBot,
    runCommand: async (argv) => {
      const detail = 'Unexpected command ' + JSON.stringify(argv);
      fail(detail);
      throw new Error(detail);
    },
  });

  Math.random = function retentionDraw() {
    return defaults.retentionDraw;
  };
  await application.start({ ingress: 'updates' });
  Math.random = () => draw;
  return application;
}
let app = await start();

async function inspect() {
  const rows = await app.prisma.message.findMany({
    orderBy: { id: 'asc' },
    include: { toolMessages: { orderBy: { id: 'asc' } } },
  });
  const history = rows.map((row) => ({
    id: row.id,
    telegramMessageId: row.telegramMessageId,
    chatId: String(row.chatId),
    fromId: String(row.fromId),
    text: row.text,
    replyToMessageId: row.replyToMessageId,
    toolCalls: row.toolCalls,
    toolMessages: row.toolMessages,
    messageAfterToolCallsId: row.messageAfterToolCallsId,
  }));

  return {
    progress: tasks.status(),
    messages: telegram.messages,
    events: telegram.events,
    history,
    turns: model.turns,
    reminders: (await app.prisma.scheduledMessage.findMany({ orderBy: { id: 'asc' } })).map(
      ({ chatId, fromId, text, sendAt }) => ({
        chatId: String(chatId),
        fromId: String(fromId),
        text,
        sendAt: sendAt.getTime(),
      }),
    ),
  };
}

async function dispatch(action: Action): Promise<Receipt> {
  switch (action.type) {
    case 'ready':
      await app.checkStartup();
      return { type: 'ready', id: sessionId, now: Date.now() };
    case 'manual':
      model.manual = true;
      return tasks.status();
    case 'answer':
      tasks.answer(action.id, action.response);
      return tasks.settle(() => app.drain());
    case 'plan':
      model.plan(action.steps);
      return tasks.status();
    case 'random':
      draw = action.value;
      return tasks.status();
    case 'restart':
      if (tasks.status().type !== 'settled')
        throw new Error('Cannot restart while waiting: ' + JSON.stringify(tasks.status()));
      await app.close();
      app = await start();
      return tasks.status();
    case 'advance':
      return tasks.settle(
        () => app.drain(),
        () => jest.advanceTimersByTimeAsync(action.milliseconds),
      );
    case 'send': {
      const update = telegram.input(action.input);
      tasks.run({ label: 'update ' + update.update_id }, () => app.handleUpdate(update));
      return tasks.settle(() => app.drain());
    }
    case 'inspect':
      return { type: 'snapshot', state: await inspect() };
    case 'close':
      model.check();
      if (tasks.status().type === 'settled') await app.close();
      else if (!model.manual)
        throw new Error('Unresolved work at close: ' + JSON.stringify(tasks.status()));
      else jest.clearAllTimers();
      return { type: 'closed' };
    default:
      throw new Error('Unexpected action ' + JSON.stringify(action satisfies never));
  }
}

try {
  for await (const line of console) {
    const action = actionSchema.parse(JSON.parse(line));
    failure = Promise.withResolvers<never>();
    report(await Promise.race([dispatch(action), failure.promise]));
    failure = undefined;
    if (action.type === 'close') break;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  report({ type: 'failed', detail: String(error), state: await inspect().catch(() => undefined) });
}
