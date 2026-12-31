import { z } from 'zod';

import type { MessageUsageModel } from './generated/prisma/models/MessageUsage.js';
import type { GptModel } from './GptModelsProvider.js';

type Contribution = Omit<MessageUsageModel, 'messageId' | 'kind' | 'recordedAt'>;

interface ChatPrice {
  input: bigint;
  cached: bigint;
  write30m: bigint;
  write12h: bigint;
  output: bigint;
}

export type Price = ChatPrice | { embedding: bigint } | { image: bigint };

export const chatPrices = {
  'gpt-6-luna': { input: 100n, cached: 10n, write30m: 125n, write12h: 250n, output: 500n },
  'gpt-6.1-terra': { input: 1000n, cached: 50n, write30m: 1250n, write12h: 2500n, output: 5000n },
  'gpt-6.2-sol': { input: 2000n, cached: 100n, write30m: 2500n, write12h: 5000n, output: 10000n },
  'gpt-6.3-astra': {
    input: 8000n,
    cached: 400n,
    write30m: 10000n,
    write12h: 20000n,
    output: 40000n,
  },
} satisfies Record<GptModel, ChatPrice>;

export const embeddingPrices = { 'text-embedding-3-small': { embedding: 20n } };
export const imagePrices = { 'dall-e-3': { hd: { '1024x1024': { image: 80_000_000n } } } };

const empty = {
  inputTokens: 0n,
  cachedInputTokens: 0n,
  cacheWrite30mTokens: 0n,
  cacheWrite12hTokens: 0n,
  outputTokens: 0n,
  embeddingTokens: 0n,
  costNanodollars: 0n,
};
const tokens = z.int().nonnegative().transform(BigInt);
const embedding = z.object({ usage: z.object({ prompt_tokens: tokens }) });
const images = z.object({ data: z.array(z.object({ url: z.string().min(1) })).min(1) });
const chat = z.object({
  service_tier: z.string().nullish(),
  created_at: z.number().optional(),
  prompt_cache_options: z.object({ ttl: z.enum(['30m', '12h']).optional() }).nullish(),
  usage: z.object({
    input_tokens: tokens,
    input_tokens_details: z
      .object({
        cached_tokens: tokens.optional(),
        cache_write_tokens: tokens.optional(),
        cache_write_tokens_details: z
          .object({ ttl_30m_tokens: tokens, ttl_12h_tokens: tokens })
          .nullish(),
      })
      .nullish(),
    output_tokens: tokens,
  }),
});

const ultraFastPromotionEnd = Date.parse('2027-03-01T00:00:00-08:00');
function tierCost(
  cost: bigint,
  tier: string | null | undefined,
  createdAt: number | undefined,
): bigint {
  switch (tier) {
    case 'priority':
    case 'fast':
      return 2n * cost;
    case 'flex':
      return (cost + 1n) / 2n;
    case 'ultrafast': {
      const timestamp = createdAt === undefined ? Date.now() : createdAt * 1000;
      return cost * (timestamp < ultraFastPromotionEnd ? 3n : 6n);
    }
    default:
      return cost;
  }
}

export function priceResponse(raw: unknown, price: Price): Contribution {
  if ('image' in price) {
    const count = images.parse(raw).data.length;
    return { ...empty, costNanodollars: BigInt(count) * price.image };
  }
  if ('embedding' in price) {
    const embeddingTokens = embedding.parse(raw).usage.prompt_tokens;
    return { ...empty, embeddingTokens, costNanodollars: embeddingTokens * price.embedding };
  }

  const { usage, prompt_cache_options, service_tier, created_at } = chat.parse(raw);
  const cachedInputTokens = usage.input_tokens_details?.cached_tokens ?? 0n;
  const writes = usage.input_tokens_details?.cache_write_tokens;
  const split = usage.input_tokens_details?.cache_write_tokens_details;
  const extended = prompt_cache_options?.ttl === '12h';
  const totalWrites = writes ?? 0n;
  const cacheWrite30mTokens = split?.ttl_30m_tokens ?? (extended ? 0n : totalWrites);
  const cacheWrite12hTokens = split?.ttl_12h_tokens ?? (extended ? totalWrites : 0n);
  if (writes !== undefined && writes !== cacheWrite30mTokens + cacheWrite12hTokens) {
    throw new Error('OpenAI cache write counts disagree');
  }
  const inputTokens =
    usage.input_tokens - cachedInputTokens - cacheWrite30mTokens - cacheWrite12hTokens;
  if (inputTokens < 0n) throw new Error('OpenAI cache counts exceed total input');
  const outputTokens = usage.output_tokens;
  const inputCost =
    inputTokens * price.input +
    cachedInputTokens * price.cached +
    cacheWrite30mTokens * price.write30m +
    cacheWrite12hTokens * price.write12h;
  const outputCost = outputTokens * price.output;
  const cost =
    usage.input_tokens > 272_000n
      ? inputCost * 2n + (outputCost * 3n) / 2n
      : inputCost + outputCost;
  return {
    inputTokens,
    cachedInputTokens,
    cacheWrite30mTokens,
    cacheWrite12hTokens,
    outputTokens,
    embeddingTokens: 0n,
    costNanodollars: tierCost(cost, service_tier, created_at),
  };
}
