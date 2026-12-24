import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
const scratch = await mkdtemp(tmpdir() + '/reminder-');
const db = scratch + '/chat.db';
Object.assign(process.env, {
  USERNAME: 'TestBot',
  TELEGRAM_TOKEN: '1:offline',
  CHAT_ALLOWLIST: '-42',
  HELICONE_API_KEY: 'fake',
  OPENAI_API_KEY: 'fake',
  SERPAPI_API_KEY: 'fake',
  DATABASE_URL: 'file:' + db,
});
const start = performance.now();
let now = Date.UTC(2026, 0, 1, 8);
const Original = Date;
globalThis.Date = class extends Original {
  constructor(...input) {
    super(...(input.length ? input : [now]));
  }
  static now() {
    return now;
  }
};
const timers = new Map();
globalThis.setTimeout = (fn, ms, ...args) => {
  const h = { unref: () => h };
  timers.set(h, { at: now + ms, fn: () => fn(...args) });
  return h;
};
globalThis.clearTimeout = (h) => timers.delete(h);
const tick = async (ms) => {
  now += ms;
  for (const [k, t] of timers)
    if (t.at <= now) {
      timers.delete(k);
      await t.fn();
    }
};
const pending = Promise.withResolvers();
const release = Promise.withResolvers();
const overlap = process.argv.includes('--overlap');
const requests = [];
globalThis.fetch = async (input, opt) => {
  const req = new Request(input, opt);
  if (!req.url.endsWith('/responses')) throw Error(req.url);
  const body = await req.json();
  requests.push(body);
  console.log('turn', requests.length, body.input.slice(-1));
  assert(requests.length <= 2);
  if (overlap && requests.length === 1) {
    pending.resolve();
    await release.promise;
  }
  const first = requests.length === 1;
  const item = first
    ? {
        type: 'function_call',
        id: 'fc_1',
        name: 'schedule-message',
        arguments: '',
        call_id: 'call_1',
      }
    : { type: 'message', role: 'assistant', content: [], id: 'msg_1' };
  const response = { model: body.model, id: 'resp_' + requests.length, output: [] };
  const events = [
    { type: 'response.created', response },
    { type: 'response.output_item.added', item, output_index: 0 },
    ...(first
      ? [
          {
            type: 'response.function_call_arguments.delta',
            output_index: 0,
            delta: JSON.stringify({ input: '600,Meet Bob' }),
          },
        ]
      : ['Reminder ', 'saved'].map((delta) => ({
          type: 'response.output_text.delta',
          delta,
          content_index: 0,
          output_index: 0,
        }))),
    { type: 'response.completed', response },
  ];
  return new Response(
    events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
};
try {
  const { applyPendingMigrations } = await import('./src/Deploy/DatabaseMigrator');
  await applyPendingMigrations({ databasePath: db });
  const { assemble } = await import('./src/inversify.config');
  let container = assemble();
  const { Bot } = await import('./src/Bot');
  const { PrismaClient } = await import('./src/generated/prisma/client');
  const { BotManager } = await import('./src/BotManager');
  const { ScheduledMessageService } = await import('./src/ScheduledMessageService');
  const chat = { id: -42, type: 'group', title: 'Team' };
  const history = [];
  const message = (name, id, text) => ({
    message_id: history.length + 1,
    date: now / 1000,
    chat,
    from: { first_name: name, username: name, id, is_bot: id === 1 },
    text,
  });
  const wire = () => {
    const tg = container.get(BotManager).getPrimaryBot();
    tg.telegram.callApi = async (method, payload) => {
      if (['sendChatAction', 'sendMessageDraft'].includes(method)) return true;
      assert.equal(method, 'sendMessage');
      if (payload.text.startsWith('Sie können') && overlap) throw Error('scripted refusal');
      const m = message('TestBot', 1, payload.text);
      m.reply_to_message = history.find(
        (h) => h.message_id === payload.reply_parameters?.message_id,
      );
      history.push(m);
      console.log('sent', m.text, m.reply_to_message?.message_id);
      return m;
    };
    return tg;
  };
  const bot = await container.getAsync(Bot);
  const tg = wire();
  tg.botInfo = { id: 1, is_bot: true, username: 'TestBot', first_name: 'TestBot' };
  tg.catch((err) => {
    throw err;
  });
  tg.on('message', (ctx) => bot.handleMessage(ctx.message));
  const incoming = async (name, id, text) => {
    const m = message(name, id, text);
    history.push(m);
    await tg.handleUpdate({ update_id: m.message_id, message: m });
  };
  const ready = performance.now();
  const originalRandom = Math.random;
  Math.random = () => 0.75;
  await incoming('Bob', 2, 'Meeting in ten minutes');
  Math.random = originalRandom;
  const answer = incoming('Alice', 3, '@TestBot remind us');
  if (overlap) {
    await pending.promise;
    await assert.rejects(incoming('Bob', 2, '/info@TestBot'), /scripted refusal/);
    assert.equal(history.length, 3);
    release.resolve();
  }
  await answer;
  assert.match(JSON.stringify(requests[0].input), /Meeting in ten minutes/);
  assert.match(JSON.stringify(requests[1].input), /Successfully scheduled/);
  assert.equal(history.at(-1).reply_to_message.message_id, 2);
  assert.equal(history.at(-1).text, 'Reminder saved');
  const prisma = container.get(PrismaClient);
  assert.equal(await prisma.scheduledMessage.count(), 1);
  assert.equal(await prisma.toolMessage.count(), 1);
  assert.equal(history[overlap ? 3 : 2].text, '[schedule-message: {input: 600,Meet Bob}]');
  assert.equal((await prisma.message.findMany()).length, history.length);
  await prisma.$disconnect();
  timers.clear();
  container = assemble();
  await container.getAsync(Bot);
  wire();
  await container.get(ScheduledMessageService).schedule();
  await tick(599999);
  assert.equal(history.length, overlap ? 5 : 4);
  await tick(1);
  const next = container.get(PrismaClient);
  for (let i = 0; i < 100 && (await next.scheduledMessage.count()); i++)
    await new Promise((r) => setImmediate(r));
  assert.equal(await next.scheduledMessage.count(), 0);
  await tick(600000);
  assert.deepEqual(
    history.slice(overlap ? 5 : 4).map((m) => m.text),
    ['Meet Bob'],
  );
  await next.$disconnect();
  console.log('OK', ready - start, performance.now() - ready);
} finally {
  await rm(scratch, { recursive: true });
}
