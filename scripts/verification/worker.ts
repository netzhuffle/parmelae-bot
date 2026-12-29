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
const { actionSchema, snapshotSchema } = await import('./protocol.js');
const { Tasks } = await import('./progress.js');
const backgroundTimer = setTimeout;
const tasks = new Tasks();
const { External } = await import('./external.js');
const { Minecraft } = await import('./minecraft.js');
const { Model } = await import('./model.js');
const minecraft = new Minecraft((command) => report({ type: 'command', command }), fail);
const model = new Model(
  (turn) => report({ type: 'model', turn }),
  (id) => tasks.hold(id),
);
const external = new External((call) => report({ type: 'external', call }));

async function simulatedFetch(input: Request | URL | string, init?: RequestInit) {
  try {
    const req =
      input instanceof Request ? new Request(input, init) : new Request(String(input), init);
    if (req.url === 'https://ai-gateway.helicone.ai/v1/responses' && req.method === 'POST') {
      return await model.fetch(req);
    }
    return await external.fetch(req);
  } catch (error) {
    // LangChain may catch a failed request and return the error as a tool result.
    fail(String(error));
    throw error;
  }
}

globalThis.fetch = Object.assign(simulatedFetch, { preconnect: globalThis.fetch.preconnect });
const { AllowedUpdateFailure, Telegram } = await import('./telegram.js');
const { applyPendingMigrations } = await import('../../src/Deploy/DatabaseMigrator.js');
const { createApplication } = await import('../../src/Application.js');

await applyPendingMigrations();
const telegram = new Telegram(fail, (event) => report({ type: 'telegram', event }));
let draw = defaults.draw;
async function start() {
  const application = await createApplication({
    backgroundTimer,
    configureBot: telegram.configureBot,
    runCommand: minecraft.runCommand,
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
    imageFileId: row.imageFileId,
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
    messages: snapshotSchema.shape.messages.parse(telegram.messages),
    events: telegram.events,
    history,
    commands: minecraft.commands,
    external: external.calls,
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

let lastUpdate: ReturnType<typeof telegram.input> | undefined;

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
    case 'external':
      external.plan(action.steps);
      return tasks.status();
    case 'minecraft':
      minecraft.plan(action.step);
      return tasks.status();
    case 'reject':
      telegram.reject(action.rejection);
      return tasks.status();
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
    case 'seed':
      telegram.seed(action.input, action.username);
      return tasks.status();
    case 'redeliver':
    case 'send': {
      if (action.type === 'send') lastUpdate = telegram.input(action.input, action.username);
      const update = lastUpdate;
      assert(update, 'No Telegram update to redeliver');
      tasks.run({ label: 'update ' + update.update_id }, async () => {
        try {
          await app.handleUpdate(update);
        } catch (error) {
          if (!(error instanceof AllowedUpdateFailure)) throw error;
        }
      });
      return tasks.settle(() => app.drain());
    }
    case 'inspect':
      return { type: 'snapshot', state: await inspect() };
    case 'close':
      telegram.check();
      minecraft.check();
      model.check();
      external.check();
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
