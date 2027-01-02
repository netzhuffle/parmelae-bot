import { expect, spyOn, test } from 'bun:test';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';
import OpenAI from 'openai';

import { applyPendingMigrations } from './Deploy/DatabaseMigrator.js';
import { ErrorService } from './ErrorService.js';
import { PrismaClient } from './generated/prisma/client.js';
import { MessageUsageService } from './MessageUsageService.js';
import { chatPrices, embeddingPrices, imagePrices, priceResponse } from './OpenAiPricing.js';
import { MessageUsageRepository } from './Repositories/MessageUsageRepository.js';

test('long context pricing uses all input, including cache reads and writes, for the whole call', () => {
  const response = (input_tokens: number) => ({
    prompt_cache_options: { ttl: '12h' },
    usage: {
      input_tokens,
      input_tokens_details: { cached_tokens: 1, cache_write_tokens: 1 },
      output_tokens: 2,
      output_tokens_details: { reasoning_tokens: 1 },
    },
  });
  const price = chatPrices['gpt-6.3-astra'];
  expect(priceResponse(response(272_000), price)).toEqual({
    inputTokens: 271_998n,
    cachedInputTokens: 1n,
    cacheWrite30mTokens: 0n,
    cacheWrite12hTokens: 1n,
    outputTokens: 2n,
    embeddingTokens: 0n,
    costNanodollars: 2_176_084_400n,
  });
  expect(priceResponse(response(272_001), price).costNanodollars).toBe(4_352_144_800n);
});

test('Flare prices the reported cached text and image inputs at their own rates', () => {
  const price = imagePrices['gpt-image-2.6-flare'].high['1024x1024'];
  const response = {
    usage: {
      input_tokens: 24,
      input_tokens_details: { text_tokens: 14, image_tokens: 10 },
      cached_tokens: 9,
      cached_tokens_details: { cached_text_tokens: 4, cached_image_tokens: 5 },
      output_tokens: 2,
    },
  };
  expect(priceResponse(response, price)).toEqual({
    inputTokens: 15n,
    cachedInputTokens: 9n,
    cacheWrite30mTokens: 0n,
    cacheWrite12hTokens: 0n,
    outputTokens: 2n,
    embeddingTokens: 0n,
    costNanodollars: 165_000n,
  });
});

test('retries with new IDs add spend but repeated JSON and incomplete stream observations count once', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'usage-'));
  const databasePath = join(dir.path, 'chat.db');
  await applyPendingMigrations({ databasePath });
  const prisma = new PrismaClient({ adapter: new PrismaBunSQLite({ url: databasePath }) });
  const usage = new MessageUsageService(new MessageUsageRepository(prisma));
  const response = { id: 'resp_1', usage: { input_tokens: 3, output_tokens: 1 } };
  const incomplete = JSON.stringify({
    type: 'response.incomplete',
    response: { ...response, id: 'partial' },
  });
  const stream = 'data: ' + incomplete + '\n\n';
  async function provider(input: Request | URL | string) {
    switch (input) {
      case 'partial':
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      case 'chat':
        return Response.json(response);
      case 'embedding':
        return Response.json(
          { usage: { prompt_tokens: 4 } },
          { headers: { 'x-request-id': 'embedding_1' } },
        );
      case 'missing':
        return Response.json({ id: 'missing' });
      default:
        throw new Error('Unexpected request');
    }
  }
  const log = spyOn(ErrorService, 'log').mockImplementation(() => undefined);
  try {
    const { id } = await prisma.message.create({
      data: {
        text: 'Hi',
        sentAt: new Date(),
        telegramMessageId: 1,
        chat: { create: { id: 1n, type: 'private' } },
        from: { create: { id: 2n, isBot: false, firstName: 'Alice' } },
      },
    });
    const chat = usage.fetchFor(chatPrices['gpt-6.1-terra'], provider);
    const embed = usage.fetchFor(embeddingPrices['text-embedding-3-small'], provider);
    const [partial, missing] = await usage.track(id, 'DIRECT', () =>
      Promise.all(
        [
          chat('partial'),
          chat('missing'),
          chat('chat'),
          chat('chat'),
          embed('embedding'),
          embed('embedding'),
        ].map(async (pending) => (await pending).text()),
      ),
    );
    expect(partial).toBe(stream);
    expect(missing).toBe(JSON.stringify({ id: 'missing' }));
    expect(log).toHaveBeenCalledTimes(1);
    const rows = await prisma.messageUsage.findMany();
    expect(rows[0]?.recordedAt).toBeInstanceOf(Date);
    expect(rows).toMatchObject([
      {
        messageId: id,
        kind: 'DIRECT',
        inputTokens: 6n,
        outputTokens: 2n,
        embeddingTokens: 4n,
        costNanodollars: 16_080n,
      },
    ]);
  } finally {
    log.mockRestore();
    await prisma.$disconnect();
  }
});

test('a response prices mixed cache writes by the reported duration', () => {
  const response = {
    prompt_cache_options: { ttl: '12h' },
    usage: {
      input_tokens: 10_000,
      input_tokens_details: {
        cached_tokens: 2_000,
        cache_write_tokens: 7_000,
        cache_write_tokens_details: { ttl_30m_tokens: 3_000, ttl_12h_tokens: 4_000 },
      },
      output_tokens: 1,
    },
  };
  expect(priceResponse(response, chatPrices['gpt-6.2-sol'])).toMatchObject({
    inputTokens: 1_000n,
    cachedInputTokens: 2_000n,
    cacheWrite30mTokens: 3_000n,
    cacheWrite12hTokens: 4_000n,
    costNanodollars: 29_710_000n,
  });
});

test('OpenAI can cancel a stalled rate limit response and charge the successful retry', async () => {
  const costs: bigint[] = [];
  const usage = new MessageUsageService({
    async increment(row) {
      costs.push(row.costNanodollars);
    },
  });
  let cancelled = false;
  let calls = 0;
  const model = 'text-embedding-3-small';
  const client = new OpenAI({
    apiKey: 'offline',
    maxRetries: 1,
    fetch: usage.fetchFor(embeddingPrices[model], async () => {
      if (++calls === 1) {
        const stalled = new ReadableStream({
          cancel() {
            cancelled = true;
          },
        });
        return new Response(stalled, { status: 429, headers: { 'retry-after-ms': '1' } });
      }
      return Response.json({ data: [], usage: { prompt_tokens: 4 } });
    }),
  });
  await usage.track(1, 'DIRECT', () => client.embeddings.create({ model, input: 'retry' }));
  expect(cancelled).toBeTrue();
  expect(costs).toEqual([80n]);
});

test('chat rates follow the service tier returned by the provider', () => {
  const response = {
    usage: { input_tokens: 1, output_tokens: 1, input_tokens_details: { cache_write_tokens: 1 } },
  };
  const luna = chatPrices['gpt-6-luna'];
  expect(priceResponse({ ...response, service_tier: 'priority' }, luna).costNanodollars).toBe(
    1250n,
  );
  expect(priceResponse({ ...response, service_tier: 'flex' }, luna).costNanodollars).toBe(313n);
  const sol = chatPrices['gpt-6.2-sol'];
  const cutoff = Date.parse('2027-03-01T08:00:00Z') / 1000;
  const ultra = { ...response, service_tier: 'ultrafast' };
  expect(priceResponse({ ...ultra, created_at: cutoff - 1 }, sol).costNanodollars).toBe(37_500n);
  expect(priceResponse({ ...ultra, created_at: cutoff }, sol).costNanodollars).toBe(75_000n);
});

test('abandoning an OpenAI stream cancels the source even without a terminal event', async () => {
  let cancelled = false;
  const usage = new MessageUsageService({
    async increment() {
      throw new Error('No usage was reported');
    },
  });
  const request = usage.fetchFor(
    chatPrices['gpt-6-luna'],
    async () =>
      new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );
  const log = spyOn(ErrorService, 'log').mockImplementation(() => undefined);
  try {
    await usage.track(1, 'DIRECT', async () => {
      const response = await request('stream');
      await response.body?.cancel();
    });
    expect(cancelled).toBeTrue();
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});

test('Flare counts cached prompt tokens once and rejects excessive cache counts', () => {
  const price = imagePrices['gpt-image-2.6-flare'].high['1024x1024'];
  const usage = {
    input_tokens: 10,
    input_tokens_details: { text_tokens: 10, image_tokens: 0, cached_tokens: 4 },
    output_tokens: 1,
  };
  expect(priceResponse({ usage }, price)).toMatchObject({
    inputTokens: 6n,
    cachedInputTokens: 4n,
    outputTokens: 1n,
    costNanodollars: 65_000n,
  });
  usage.input_tokens_details.cached_tokens = 11;
  expect(() => priceResponse({ usage }, price)).toThrow('OpenAI image cache counts disagree');
});
