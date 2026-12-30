import { expect, spyOn, test } from 'bun:test';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';

import { applyPendingMigrations } from './Deploy/DatabaseMigrator.js';
import { ErrorService } from './ErrorService.js';
import { PrismaClient } from './generated/prisma/client.js';
import { MessageUsage } from './MessageUsage.js';
import { chatPrices, embeddingPrices, priceResponse } from './OpenAiPricing.js';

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

test('retries with new IDs add spend but repeated JSON and incomplete stream observations count once', async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'usage-'));
  const databasePath = join(dir.path, 'chat.db');
  await applyPendingMigrations({ databasePath });
  const prisma = new PrismaClient({ adapter: new PrismaBunSQLite({ url: databasePath }) });
  const usage = new MessageUsage(prisma);
  const response = { id: 'resp_1', usage: { input_tokens: 3, output_tokens: 1 } };
  const incomplete = JSON.stringify({
    type: 'response.incomplete',
    response: { ...response, id: 'partial' },
  });
  const stream = 'data: ' + incomplete + '\n\n';
  const embedding = () =>
    Response.json({ usage: { prompt_tokens: 4 } }, { headers: { 'x-request-id': 'embedding_1' } });
  const provider = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
    )
    .mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(embedding())
    .mockResolvedValueOnce(embedding())
    .mockResolvedValueOnce(Response.json({ id: 'missing' }));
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
    const chat = usage.fetchFor(chatPrices['gpt-6.1-terra']);
    const embed = usage.fetchFor(embeddingPrices['text-embedding-3-small']);
    const result = await usage.track(id, 'DIRECT', async () =>
      Promise.all(
        [chat, chat, chat, embed, embed, chat].map(async (request) =>
          (await request('https://api.openai.com')).text(),
        ),
      ),
    );
    expect(result[0]).toBe(stream);
    expect(result[5]).toBe('{"id":"missing"}');
    expect(log).toHaveBeenCalledTimes(1);
    expect(await prisma.messageUsage.findMany()).toMatchObject([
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
    provider.mockRestore();
    log.mockRestore();
    await prisma.$disconnect();
  }
});
