import assert from 'node:assert/strict';

import { installIsolation } from './isolation.js';
import type { Action, Receipt } from './protocol.js';

const writeReceiptLine = console.log.bind(console);
console.log = console.info = console.debug = console.error;

function report(receipt: Receipt) {
  writeReceiptLine(JSON.stringify(receipt));
}

function fail(detail: string) {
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
jest.setSystemTime(new Date('2026-01-01T08:00:00Z'));
const { actionSchema } = await import('./protocol.js');
const { Telegram } = await import('./telegram.js');
const { applyPendingMigrations } = await import('../../src/Deploy/DatabaseMigrator.js');
const { createApplication } = await import('../../src/Application.js');

await applyPendingMigrations();
const telegram = new Telegram(fail);
const app = await createApplication({
  configureBot: telegram.configureBot,
  runCommand: async (argv) => {
    const detail = 'Unexpected command ' + JSON.stringify(argv);
    fail(detail);
    throw new Error(detail);
  },
});

async function dispatch(action: Action): Promise<Receipt> {
  switch (action.type) {
    case 'ready':
      await app.checkStartup();
      return { type: 'ready', id: sessionId, now: Date.now() };
    case 'send':
      await app.handleUpdate(telegram.input(action.input));
      await app.drain();
      return { type: 'settled' };
    case 'inspect': {
      const rows = await app.prisma.message.findMany({ orderBy: { id: 'asc' } });
      const history = rows.map(
        ({ id, telegramMessageId, chatId, fromId, text, replyToMessageId }) => ({
          id,
          telegramMessageId,
          chatId: String(chatId),
          fromId: String(fromId),
          text,
          replyToMessageId,
        }),
      );
      return {
        type: 'snapshot',
        state: { messages: telegram.messages, events: telegram.events, history },
      };
    }
    case 'close':
      await app.close();
      return { type: 'closed' };
    default:
      throw new Error('Unexpected action ' + JSON.stringify(action satisfies never));
  }
}

try {
  Math.random = function retentionDraw() {
    return 0.5;
  };
  await app.start({ ingress: 'updates' });
  Math.random = function ordinaryMessageDraw() {
    return 0.75;
  };
  for await (const line of console) {
    const action = actionSchema.parse(JSON.parse(line));
    report(await dispatch(action));
    if (action.type === 'close') break;
  }
} catch (error) {
  console.error(error);
  fail(String(error));
}
