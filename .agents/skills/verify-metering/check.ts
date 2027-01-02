import { Database } from 'bun:sqlite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Glob, version } from 'bun';

import { readInstallation } from '../../../scripts/verification/evidence.ts';
import type { ExternalPlan } from '../../../scripts/verification/external.ts';
import { launch, withSession, type Session } from '../../../scripts/verification/session.ts';
import { gptModelIds } from '../../../src/GptModelsProvider.ts';

assert.equal(version, '1.5.0');
// One simulated Responses receipt has 5 ordinary, 3 cached, 2 short writes and 1 output.
const receipt = new Map([
  ['gpt-6-luna', 1280],
  ['gpt-6.1-terra', 12650],
  ['gpt-6.2-sol', 25300],
  ['gpt-6.3-astra', 101200],
]);
assert.deepEqual([...receipt.keys()].toSorted(), [...gptModelIds].toSorted());

const sites: string[] = [];
for (const path of new Glob('src/**/*.ts').scanSync('.')) {
  if (
    path.endsWith('.test.ts') ||
    path.startsWith('src/generated/') ||
    path.startsWith('src/Fakes/')
  )
    continue;
  const source = readFileSync(path, 'utf8');
  for (const [site] of source.matchAll(
    /\b(?:new\s+(?:ChatOpenAI|OpenAI\w*)|fetch\s*\(|openAiKey|OPENAI_API_KEY|api\.openai\.com)/g,
  ))
    sites.push(path + ' ' + site);
}
assert.deepEqual(
  sites.toSorted(),
  [
    'src/Config.ts openAiKey',
    'src/Config.ts openAiKey',
    'src/Config.ts OPENAI_API_KEY',
    'src/Config.ts OPENAI_API_KEY',
    'src/Config.ts OPENAI_API_KEY',
    'src/Tools/SerpAPI.ts fetch(',
    'src/inversify.config.ts new ChatOpenAI',
    'src/inversify.config.ts new OpenAIEmbeddings',
    'src/inversify.config.ts new OpenAI',
    ...Array<string>(3).fill('src/inversify.config.ts openAiKey'),
  ].toSorted(),
);
const final = { chunks: ['Finished'] };
const page = 'https://proof.example/page';
const vector = {
  url: 'https://api.openai.com/v1/embeddings',
  method: 'POST' as const,
  json: {
    usage: { prompt_tokens: 7, total_tokens: 7 },
    data: [
      { index: 0, embedding: Buffer.from(new Float32Array([1, 0]).buffer).toString('base64') },
    ],
  },
};
const image = {
  url: 'https://api.openai.com/v1/images/generations',
  method: 'POST' as const,
  json: {
    data: [
      {
        b64_json:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jIfoAAAAASUVORK5CYII=',
      },
    ],
    usage: {
      input_tokens: 16,
      input_tokens_details: { text_tokens: 12, image_tokens: 4 },
      output_tokens: 100,
      total_tokens: 116,
    },
  },
};
const tools = {
  image: { call: { name: 'generate-image', arguments: { prompt: 'Fox' } }, external: [image] },
  summary: {
    call: { name: 'web-browser', arguments: { input: page } },
    external: [{ url: page, html: '<body>Page</body>' }],
  },
  lookup: {
    call: { name: 'web-browser', arguments: { input: page + ',when' } },
    external: [{ url: page, html: '<body>Today</body>' }, vector, vector],
  },
};
const routes = {
  mention: { text: '@TestBot help' },
  reply: { text: 'Please help', replyTo: 1 },
  comment: { text: '/comment@TestBot', replyTo: 2 },
  username: { text: '@TestBot', replyTo: 2 },
  spontaneous: { text: 'Hi' },
};
type Route = keyof typeof routes;
type Tool = keyof typeof tools;
async function run(label: string, body: (s: Session, db: Database) => Promise<void>) {
  const s = await launch();
  try {
    await withSession(s, async () => {
      const { scratch } = await readInstallation(s.evidenceDir);
      using db = new Database(join(scratch, 'chat.db'), { readonly: true });
      await body(s, db);
    });
  } catch (error) {
    console.error(label, s.evidenceDir);
    throw error;
  }
}
function totals(db: Database) {
  return db
    .query(`SELECT m.chatId,m.telegramMessageId,m.fromId,u.kind,u.inputTokens,u.cachedInputTokens,
 u.cacheWrite30mTokens,u.cacheWrite12hTokens,u.outputTokens,u.embeddingTokens,u.costNanodollars
 FROM MessageUsage u JOIN Message m ON u.messageId=m.id ORDER BY m.chatId,m.telegramMessageId,u.kind`)
    .all();
}
function expected(
  chatId: number,
  telegramMessageId: number,
  fromId: number,
  kind: string,
  models: string[],
  embeddings = 0,
  images = 0,
) {
  const calls = models.length;
  return {
    chatId,
    telegramMessageId,
    fromId,
    kind,
    inputTokens: calls * 5 + images * 16,
    cachedInputTokens: calls * 3,
    cacheWrite30mTokens: calls * 2,
    cacheWrite12hTokens: 0,
    outputTokens: calls + images * 100,
    embeddingTokens: embeddings * 7,
    costNanodollars:
      models.reduce((sum, m) => {
        const amount = receipt.get(m);
        assert(amount, m);
        return sum + amount;
      }, 0) +
      embeddings * 140 +
      images * 3_092_000,
  };
}
async function select(s: Session, model: string) {
  await s.plan([{ tool: { name: 'gpt-model-set', arguments: { input: model } } }, final]);
  await s.send({ chatId: -44, text: '@TestBot switch' });
  const { turns } = await s.inspect();
  assert.equal(turns.length, 2);
  return expected(
    -44,
    1,
    2,
    'DIRECT',
    turns.map((t) => t.request.model),
  );
}
let paths = 0;
async function matrix(model: string, route: Route) {
  await run(model + ' ' + route, async (s, db) => {
    const rows = [await select(s, model)];
    await s.send({ text: 'Hello' }, 'TestBot');
    await s.send({ text: 'Quoted', userId: 3, firstName: 'Bob' });
    if (route === 'spontaneous') await s.random(0);
    const names: Tool[] = ['image', 'lookup', 'summary'];
    const words: Tool[][] = [
      [],
      ...names.map((a) => [a]),
      ...names.flatMap((a) => names.map((b) => [a, b])),
    ];
    /* oxlint-disable no-await-in-loop -- Every step advances the same bot session and checks its cumulative rows. */
    for (const word of words) {
      const before = await s.inspect();
      const id = before.messages.filter((m) => m.chat.id === -42).length + 1;
      const ext = word.flatMap((k): ExternalPlan => tools[k].external);
      if (ext.length) await s.external(ext);
      await s.plan([...word.flatMap((k) => [{ tool: tools[k].call }, final]), final]);
      const result = await s.send(routes[route]);
      assert.equal(result.type, 'settled');
      const after = await s.inspect();
      const models = after.turns.slice(before.turns.length).map((t) => t.request.model);
      const calls = after.external.slice(before.external.length);
      assert.equal(models.length, 1 + word.length * 2);
      assert.equal(models[0], model);
      assert.deepEqual(
        calls.map((c) => c.url),
        ext.map((c) => c.url),
      );
      rows.push(
        expected(
          -42,
          id,
          2,
          route === 'spontaneous' ? 'INDIRECT' : 'DIRECT',
          models,
          calls.filter((c) => c.url === vector.url).length,
          calls.filter((c) => c.url === image.url).length,
        ),
      );
      try {
        assert.deepEqual(totals(db), rows);
      } catch (e) {
        console.error('tool sequence', word);
        throw e;
      }
      paths++;
    }
    /* oxlint-enable no-await-in-loop */
  });
}
const sol = 'gpt-6.2-sol';
async function delayed(model: string) {
  await run('week ' + model, async (s, db) => {
    const setup = await select(s, model);
    await s.send({ text: 'Hello' }, 'TestBot');
    await s.plan([final, final]);
    await s.send({ text: 'This is my proposal for the meeting. '.repeat(4), replyTo: 1 });
    await s.random(0);
    await s.advance((7 * 24 + 3) * 3600000);
    const { turns } = await s.inspect();
    assert.deepEqual(
      turns.slice(2).map((t) => t.request.model),
      [model, model],
    );
    assert.deepEqual(totals(db), [
      setup,
      expected(-42, 2, 2, 'DIRECT', [model]),
      expected(-42, 2, 2, 'INDIRECT', [model]),
    ]);
  });
}
async function overlap(order: string) {
  await run(order, async (s, db) => {
    await s.manual();
    await s.send({ text: '@TestBot hi' });
    await s.random(0);
    await s.send({ text: 'Hello', userId: 3, firstName: 'Bob' });
    const pending = new Map([
      ['A', 1],
      ['B', 2],
    ]);
    let next = 3;
    const completed: string[] = [];
    /* oxlint-disable no-await-in-loop -- Release one held response at a time in the selected order. */
    for (const actor of order) {
      const id = pending.get(actor)!;
      if (id <= 2) {
        await s.answer(id, { tool: { name: 'date-time', arguments: {} } });
        pending.set(actor, next++);
      } else await s.answer(id, final);
      completed.push(actor);
      const counts = (a: string) => completed.filter((x) => x === a).map(() => sol);
      assert.deepEqual(totals(db), [
        ...(completed.includes('A') ? [expected(-42, 1, 2, 'DIRECT', counts('A'))] : []),
        ...(completed.includes('B') ? [expected(-42, 2, 3, 'INDIRECT', counts('B'))] : []),
      ]);
    }
    /* oxlint-enable no-await-in-loop */
    const state = await s.inspect();
    assert.equal(state.progress.type, 'settled');
    assert.equal(state.turns.length, 4);
    assert.deepEqual(totals(db), [
      expected(-42, 1, 2, 'DIRECT', [sol, sol]),
      expected(-42, 2, 3, 'INDIRECT', [sol, sol]),
    ]);
  });
}

await run('parallel images', async (s, db) => {
  await s.external([image, image]);
  await s.plan([{ tool: [tools.image.call, tools.image.call] }, final, final, final]);
  await s.send({ text: '@TestBot two foxes' });
  const { turns, external } = await s.inspect();
  assert.equal(external.length, 2);
  assert.equal(turns.length, 4);
  assert.deepEqual(totals(db), [
    expected(
      -42,
      1,
      2,
      'DIRECT',
      turns.map((t) => t.request.model),
      0,
      2,
    ),
  ]);
});
const allRoutes: Route[] = ['mention', 'reply', 'comment', 'username', 'spontaneous'];
await Promise.all(['AABB', 'ABAB', 'ABBA', 'BAAB', 'BABA', 'BBAA'].map(overlap));
await Promise.all(
  [...receipt.keys()].map(async (model) => {
    // oxlint-disable-next-line no-await-in-loop -- Limit worker processes to one per model.
    for (const route of allRoutes) await matrix(model, route);
    await delayed(model);
    console.log(model, 'passed');
  }),
);
assert.equal(paths, 260);
console.log(
  'PASS',
  paths,
  'immediate paths, 4 delayed paths, parallel images, 6 overlapping completion orders',
);
