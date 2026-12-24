import 'reflect-metadata/lite';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk } from '@langchain/core/outputs';
import { ChatOpenAI, OpenAIEmbeddings } from '@langchain/openai';
import { TelegramError } from 'telegraf';
import { Bot } from '../src/Bot';
import { BotManager } from '../src/BotManager';
import { MessageStorageService } from '../src/MessageStorageService';
import { TelegramPollingHealthService } from '../src/TelegramPollingHealthService';
import { TelegramPollingSupervisor } from '../src/TelegramPollingSupervisor';
import { PrismaClient } from '../src/generated/prisma/client';
import { GptModels, GptModelsProvider, GptModelsSettings } from '../src/GptModelsProvider';
import container from '../src/inversify.config';

type Ingress = 'inject' | 'poll';
type TelegramTransport = 'intercept' | 'http';
type Model = 'scripted' | 'responses' | 'responses-fetch';
type Fault = 'ok' | 'draft-429' | 'final-403' | 'bad-sse' | 'bad-model' | 'bad-args';
const [ingress, transport, modelKind, fault, pollStop = 'in-flight'] = Bun.argv.slice(2) as [
  Ingress, TelegramTransport, Model, Fault, ('in-flight' | 'between-requests')?,
];
assert(['inject', 'poll'].includes(ingress));
assert(['intercept', 'http'].includes(transport));
assert(['scripted', 'responses', 'responses-fetch'].includes(modelKind));
assert(['ok', 'draft-429', 'final-403', 'bad-sse', 'bad-model', 'bad-args'].includes(fault));

const sample = await mkdtemp(join(import.meta.dir, 'run-'));
const dbFile = join(sample, 'messages.db');
const initializedDb = new Database(dbFile, { create: true });
const migrations = join(import.meta.dir, '../prisma/migrations');
for (const migration of (await readdir(migrations, { withFileTypes: true })).filter(x => x.isDirectory()).sort((a,b) => a.name.localeCompare(b.name))) {
  initializedDb.exec(await readFile(join(migrations, migration.name, 'migration.sql'), 'utf8'));
}
initializedDb.close();

Object.assign(process.env, {
  DATABASE_URL: 'file:' + dbFile,
  USERNAME: 'offlinefixturebot',
  TELEGRAM_TOKEN: '123456:offline-fixture',
  OPENAI_API_KEY: 'offline-openai',
  HELICONE_API_KEY: 'offline-helicone',
  SERPAPI_API_KEY: 'offline-serpapi',
  CHAT_ALLOWLIST: '-1900',
  SENTRY_DSN: '',
});
Math.random = () => 0.5;

const me = { id: 123456, is_bot: true, username: 'offlinefixturebot', first_name: 'Offline Fixture' };
const chat = { id: -1900, type: 'group', title: 'Synthetic #199' } as const;
const mention = {
  message_id: 32,
  date: 1798117200,
  chat,
  from: { id: 21, is_bot: false, first_name: 'Alice' },
  text: '@offlinefixturebot Which identity are you?',
  entities: [{ type: 'mention' as const, offset: 0, length: 18 }],
};
const update = { update_id: 70, message: mention };
const answer = ['This is ', 'Schi Parmelä.'];
const identityTool = 'identity-query';
const toolCallId = 'call_offline_199';
const expectedToolResult = 'Schi Parmelä';
const events: { event: string; data: unknown }[] = [];
const log = (event: string, data: unknown) => {
  events.push({ event, data });
  console.log(JSON.stringify({ event, data }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
};
log('case', { ingress, transport, modelKind, fault, pollStop, dbFile });

const jsonReply = (result: unknown) => ({ ok: true, result });
function telegramProblem(code: number, description: string, parameters?: { retry_after: number }) {
  return { ok: false, error_code: code, description, parameters };
}
let deliveredMessages = 0;
let modelRequests = 0;
let draftCalls = 0;
const draftTexts: string[] = [];
let successfulDrafts = 0;
let offsetSeen = false;
let updateReleased = false;
let processingFinished = false;
let processingError: unknown;
const waitUntil = async (description: string, predicate: () => boolean) => {
  const deadline = Date.now() + 5_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw Error('Timed out waiting for ' + description);
    await Bun.sleep(5);
  }
};
async function telegramApi(method: string, payload: Record<string, any>) {
  switch (method) {
    case 'getMe': return jsonReply(me);
    case 'deleteWebhook': return jsonReply(true);
    case 'getWebhookInfo': return jsonReply({ url: '', pending_update_count: 0 });
    case 'getUpdates':
      if (payload.offset === 71) offsetSeen = true;
      if (!updateReleased && payload.offset === 0) {
        updateReleased = true;
        return jsonReply([update]);
      }
      if (payload.limit !== 1) await Bun.sleep(200);
      return jsonReply([]);
    case 'sendChatAction': return jsonReply(true);
    case 'sendMessageDraft':
      draftCalls++;
      draftTexts.push(payload.text);
      if (fault === 'draft-429') return telegramProblem(429, 'Too Many Requests', { retry_after: 60 });
      successfulDrafts++;
      return jsonReply(true);
    case 'sendMessage':
      if (fault === 'final-403' && payload.reply_parameters) {
        return telegramProblem(403, 'Forbidden: synthetic final delivery rejection');
      }
      return jsonReply({
        message_id: 100 + ++deliveredMessages,
        from: me,
        date: mention.date + deliveredMessages,
        chat,
        text: payload.text,
        entities: payload.entities,
        ...(payload.reply_parameters ? { reply_to_message: mention } : {}),
      });
    default: throw Error('Unexpected Telegram method ' + method);
  }
}

async function *textParts() {
  yield answer[0]!;
  await waitUntil('first draft request', () => fault === 'draft-429'
    ? draftCalls > 0 : draftTexts.some(text => text.includes(answer[0]!.trim())));
  yield answer[1]!;
  if (fault !== 'draft-429') {
    await waitUntil('second draft request', () => draftTexts.some(text => text.includes(answer.join(''))));
  }
}

class ScriptedModel extends BaseChatModel {
  _llmType() { return 'offline-fixture'; }
  bindTools(tools: { name: string }[]) {
    log('scripted-bound-tools', tools.map(({ name }) => name));
    return this;
  }
  async _generate() { throw Error('Expected streaming model'); }
  async *_streamResponseChunks(messages: BaseMessage[], _options: unknown, runManager?: CallbackManagerForLLMRun) {
    modelRequests++;
    const input = messages.map((msg) => ({
      type: msg.getType(),
      content: msg.content,
      toolCallId: 'tool_call_id' in msg ? msg.tool_call_id : undefined,
      toolCalls: 'tool_calls' in msg ? msg.tool_calls : undefined,
    }));
    log('scripted-request', { turn: modelRequests, input });
    if (input.some(x => x.type === 'tool')) {
      if (fault === 'bad-model') throw Error('Synthetic exception from scripted model');
      for await (const text of textParts()) {
        const chunk = new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text }) });
        yield chunk;
        await runManager?.handleLLMNewToken(text, { prompt: 0, completion: 0 }, undefined, undefined, undefined, { chunk });
      }
      return;
    }
    yield new ChatGenerationChunk({
      text: '',
      message: new AIMessageChunk({
        content: '',
        tool_call_chunks: [{ name: identityTool, args: '{}', id: toolCallId, index: 0 }],
      }),
    });
  }
}

async function *responsesEvents(body: Record<string, any>) {
  const turn = ++modelRequests;
  log('responses-request', { turn, body });
  const sequence = (type: string, fields: object) => ({ type, ...fields });
  yield sequence('response.created', { response: { id: 'resp_' + turn, model: body.model } });
  if (body.input.some((item: { type: string }) => item.type === 'function_call_output')) {
    if (fault === 'bad-sse') {
      yield '{bad-json';
      return;
    }
    const itemId = 'msg_' + turn;
    const item = { id: itemId, type: 'message', role: 'assistant', status: 'in_progress', content: [] };
    yield sequence('response.output_item.added', { output_index: 0, item });
    for await (const delta of textParts()) {
      yield sequence('response.output_text.delta', { output_index: 0, content_index: 0, item_id: itemId, delta });
    }
    const outputText = { type: 'output_text', text: answer.join(''), annotations: [] };
    const completed = { ...item, status: 'completed', content: [outputText] };
    yield sequence('response.output_item.done', { output_index: 0, item: completed });
    yield sequence('response.completed', { response: { id: 'resp_' + turn, model: body.model, status: 'completed', output: [completed] } });
    return;
  }
  const item = {
    type: 'function_call', id: 'fc_' + turn, call_id: toolCallId, name: identityTool,
    arguments: '', status: 'in_progress',
  };
  yield sequence('response.output_item.added', { output_index: 0, item });
  const argumentParts = fault === 'bad-args' ? ['bad-json'] : ['{', '}'];
  for (const delta of argumentParts) {
    yield sequence('response.function_call_arguments.delta', { output_index: 0, item_id: item.id, delta });
  }
  const completed = { ...item, status: 'completed', arguments: argumentParts.join('') };
  yield sequence('response.output_item.done', { output_index: 0, item: completed });
  yield sequence('response.completed', { response: { id: 'resp_' + turn, model: body.model, status: 'completed', output: [completed] } });
}

async function fixtureFetch(request: Request) {
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST') throw Error('Unexpected method ' + request.method);
    const body = await request.json() as Record<string, unknown>;
    if (transport === 'http' && pathname.startsWith('/bot123456:offline-fixture/')) {
      const method = pathname.split('/').at(-1)!;
      const response = await telegramApi(method, body);
      log('telegram-http', { method, body, response });
      return Response.json(response, { status: response.ok ? 200 : response.error_code });
    }
    if (modelKind !== 'scripted' && pathname === '/v1/responses') {
      return new Response((async function *() {
        let eventId = 0;
        for await (const event of responsesEvents(body)) {
          log('sse-frame', event);
          if (typeof event === 'string') yield 'event: response.output_text.delta\ndata: ' + event + '\n\n';
          else {
            const data = JSON.stringify({ sequence_number: eventId++, ...event });
            yield 'event: ' + event.type + '\ndata: ' + data + '\n\n';
          }
        }
      })(), { headers: { 'content-type': 'text/event-stream' } });
    }
    log('unexpected-http', { pathname, body });
    return new Response('Unexpected synthetic route', { status: 418 });
}
const server = transport === 'http' || modelKind === 'responses' ? Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: fixtureFetch,
}) : null;
const syntheticModelOrigin = 'http://127.0.0.1:1';
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (input: URL | Request | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (modelKind === 'responses-fetch' && url.origin === syntheticModelOrigin
      && url.pathname === '/v1/responses') {
      const request = new Request(input, init);
      log('model-fetch-intercept', { method: request.method, url: url.href });
      return fixtureFetch(request);
    }
    assert.equal(url.origin, server?.url.origin, 'Blocked non-fixture fetch');
    return originalFetch(input, { ...init, proxy: undefined });
  },
  { preconnect: originalFetch.preconnect },
);
const models = new GptModelsProvider({
  cheap: modelKind !== 'scripted'
    ? new ChatOpenAI({
        ...GptModelsSettings[GptModels.Cheap],
        apiKey: 'offline-openai',
        configuration: {
          baseURL: new URL('/v1', modelKind === 'responses-fetch' ? syntheticModelOrigin : server!.url).href,
          fetch: globalThis.fetch,
        },
      })
    : new ScriptedModel({}) as unknown as ChatOpenAI,
  advanced: undefined as unknown as ChatOpenAI,
  embeddings: new OpenAIEmbeddings({
    apiKey: 'offline-openai',
    configuration: { baseURL: 'http://127.0.0.1:1/v1', fetch: globalThis.fetch },
  }),
});
await container.rebind(GptModelsProvider).toConstantValue(models);
const prisma = container.get(PrismaClient);
const bot = await container.getAsync(Bot);
const botManager = container.get(BotManager);
const telegraf = botManager.getPrimaryBot();
const telegram = telegraf.telegram;
Object.assign(telegram.options, {
  apiRoot: server?.url.href ?? 'http://127.0.0.1:1/',
  agent: undefined,
});
if (transport === 'intercept') {
  telegram.callApi = (async (method: string, body: Record<string, unknown> = {}) => {
    const response = await telegramApi(method, body);
    log('telegram-intercept', { method, body, response });
    if (!response.ok) throw new TelegramError(response, { method, payload: body });
    return response.result;
  }) as typeof telegram.callApi;
}
const supervisor = container.get(TelegramPollingSupervisor);
let launchPromise: Promise<void> | undefined;
let pollingStopped = false;
if (ingress === 'inject') supervisor.start = () => {};
else {
  const launch = telegraf.launch.bind(telegraf);
  telegraf.launch = ((...args: Parameters<typeof telegraf.launch>) => {
    launchPromise = launch(...args);
    return launchPromise;
  }) as typeof telegraf.launch;
  if (pollStop === 'between-requests') {
    const handleUpdate = telegraf.handleUpdate.bind(telegraf);
    telegraf.handleUpdate = async (...args) => {
      await handleUpdate(...args);
      supervisor.stop();
      telegraf.stop('fixture dispatched first update');
      pollingStopped = true;
    };
  }
}
container.get(MessageStorageService).startDailyDeletion = () => {};
const productionHandleMessage = bot.handleMessage.bind(bot);
bot.handleMessage = async (message) => {
  log('production-handler-entered', { messageId: message.message_id });
  try {
    await productionHandleMessage(message);
  } catch (error) {
    processingError = error;
    log('production-handler-error', { name: (error as Error).name, message: (error as Error).message });
    throw error;
  } finally {
    processingFinished = true;
  }
};
try {
  bot.start();
  if (ingress === 'inject') {
    await telegraf.handleUpdate(update);
    log('update-injection-returned', { processingFinished });
  }
  await waitUntil('production message completion', () => processingFinished);
  if (ingress === 'poll') await waitUntil('offset advanced to 71', () => offsetSeen);
  const rows = await prisma.message.findMany({
    select: {
      id: true, telegramMessageId: true, text: true, replyToMessageId: true,
      toolCalls: true, toolMessages: { select: { toolCallId: true, text: true } },
      messageAfterToolCallsId: true,
    },
    orderBy: { id: 'asc' },
  });
  log('persisted-messages', rows);
  const modelEvents = events.filter(({ event }) => event === 'responses-request' || event === 'scripted-request');
  const serializedInputs = JSON.stringify(modelEvents);
  const announcements = rows.filter(row => row.toolMessages.length > 0);
  const final = rows.find(row => row.replyToMessageId === rows[0]?.id);
  const observed = {
    modelRequests, draftCalls, draftTexts, successfulDrafts, deliveredMessages, offsetSeen,
    toolResults: announcements.map(row => row.toolMessages),
    finalText: final?.text,
    processingError: (processingError as Error | undefined)?.message,
  };
  log('observed', observed);
  assert.equal(rows[0]?.telegramMessageId, mention.message_id);
  assert(serializedInputs.includes(mention.text), 'mention missing from model input');
  if (fault === 'ok' || fault === 'draft-429' || fault === 'final-403') {
    assert.equal(modelRequests, 2);
    assert.equal(announcements.length, 1);
    assert.deepEqual(announcements[0]!.toolMessages, [{ toolCallId, text: expectedToolResult }]);
    const nextInput = (modelEvents[1]!.data as { body?: { input: Record<string, unknown>[] }; input?: Record<string, unknown>[] });
    const toolOutput = nextInput.body
      ? nextInput.body.input.find(x => x.type === 'function_call_output')
      : nextInput.input!.find(x => x.type === 'tool');
    assert.equal(toolOutput?.call_id ?? toolOutput?.toolCallId, toolCallId);
    assert.equal(toolOutput?.output ?? toolOutput?.content, expectedToolResult);
    if (modelKind !== 'scripted') {
      const request = (modelEvents[0]!.data as { body: { tools: { name: string }[]; stream: boolean } }).body;
      assert(request.stream);
      assert(request.tools.some(tool => tool.name === identityTool));
    }
    assert(fault === 'draft-429' ? draftCalls === 1 : (draftCalls >= 2 && draftCalls <= 3));
    assert.equal(successfulDrafts, fault === 'draft-429' ? 0 : draftCalls);
    if (fault === 'final-403') {
      assert.equal(deliveredMessages, 1);
      assert.match((processingError as Error).message, /403/);
      assert.equal(final, undefined);
      assert.equal(announcements[0]!.messageAfterToolCallsId, null);
    } else {
      assert.equal(deliveredMessages, 2);
      assert.equal(final?.text, answer.join(''));
      assert.equal(announcements[0]!.messageAfterToolCallsId, final.id);
      assert.equal(processingError, undefined);
    }
  } else if (fault === 'bad-sse' || fault === 'bad-model') {
    assert.equal(modelRequests, 6);
    assert.equal(announcements.length, 3);
    assert.match(final?.text ?? '', /^Fehler:/);
    assert.equal(processingError, undefined);
  } else {
    assert.equal(announcements.length, 0);
    assert.match(final?.text ?? '', /^Fehler:/);
  }
} finally {
  supervisor.stop();
  container.get(TelegramPollingHealthService).stop();
  if (ingress === 'poll' && updateReleased) {
    if (!pollingStopped) telegraf.stop('fixture complete');
  }
  try {
    await launchPromise;
  } finally {
    await prisma.$disconnect();
    await server?.stop(true);
  }
}
log('outcome', 'PASS');
