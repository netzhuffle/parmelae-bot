import { AsyncLocalStorage } from 'node:async_hooks';

import { injectable } from 'inversify';
import { Stream } from 'openai/streaming';
import { z } from 'zod';

import { ErrorService } from './ErrorService.js';
import { PrismaClient } from './generated/prisma/client.js';
import type { SpendKind } from './generated/prisma/enums.js';
import { type Price, priceResponse } from './OpenAiPricing.js';

interface Generation {
  messageId: number;
  kind: SpendKind;
  observations: Promise<void>[];
}

const MAX_RECENT_CALLS = 4096;
const terminalEvent = z.object({
  type: z.enum(['response.completed', 'response.incomplete', 'response.failed']),
  response: z.object({}).loose(),
});
const providerId = z.object({ id: z.string().min(1) });

async function readResponse(response: Response): Promise<unknown> {
  const copy = response.clone();
  if (!copy.headers.get('content-type')?.includes('text/event-stream')) return copy.json();
  for await (const event of Stream.fromSSEResponse<unknown>(copy, new AbortController())) {
    if (!event || typeof event !== 'object' || !('response' in event)) continue;
    const terminal = terminalEvent.safeParse(event);
    if (terminal.success) return terminal.data.response;
  }
  throw new Error('OpenAI stream ended without usage');
}

@injectable()
export class MessageUsage {
  private readonly generation = new AsyncLocalStorage<Generation>();
  private readonly seen = new Set<string>();

  constructor(private readonly prisma: PrismaClient) {}

  async track<T>(messageId: number, kind: SpendKind, generate: () => Promise<T>): Promise<T> {
    const observations: Promise<void>[] = [];
    try {
      return await this.generation.run({ messageId, kind, observations }, generate);
    } finally {
      await Promise.all(observations);
    }
  }

  fetchFor(price: Price) {
    return async (input: Request | URL | string, init?: RequestInit) => {
      const generation = this.generation.getStore();
      const response = await fetch(input, init);
      if (!generation) {
        ErrorService.log(new Error('OpenAI request outside a generated reply'));
      } else {
        generation.observations.push(
          this.record(generation, response, price).catch((cause: unknown) =>
            ErrorService.log(new Error('Failed to record OpenAI usage', { cause })),
          ),
        );
      }
      return response;
    };
  }

  private async record({ messageId, kind }: Generation, response: Response, price: Price) {
    const payload = await readResponse(response);
    if (!response.ok && !(payload && typeof payload === 'object' && 'usage' in payload)) return;
    const id = providerId.safeParse(payload).data?.id ?? response.headers.get('x-request-id');
    if (id && this.seen.has(id)) return;
    const delta = priceResponse(payload, price);
    if (id) {
      this.seen.add(id);
      if (this.seen.size > MAX_RECENT_CALLS) {
        const oldest = this.seen.values().next();
        if (!oldest.done) this.seen.delete(oldest.value);
      }
    }
    await this.prisma.$executeRaw`
      INSERT INTO "MessageUsage" (
        "messageId", "kind", "inputTokens", "cachedInputTokens", "cacheWrite30mTokens",
        "cacheWrite12hTokens", "outputTokens", "embeddingTokens", "costNanodollars"
      ) VALUES (
        ${messageId}, ${kind}, ${delta.inputTokens}, ${delta.cachedInputTokens}, ${delta.cacheWrite30mTokens},
        ${delta.cacheWrite12hTokens}, ${delta.outputTokens}, ${delta.embeddingTokens}, ${delta.costNanodollars}
      )
      ON CONFLICT ("messageId", "kind") DO UPDATE SET
        "inputTokens" = "inputTokens" + excluded."inputTokens",
        "cachedInputTokens" = "cachedInputTokens" + excluded."cachedInputTokens",
        "cacheWrite30mTokens" = "cacheWrite30mTokens" + excluded."cacheWrite30mTokens",
        "cacheWrite12hTokens" = "cacheWrite12hTokens" + excluded."cacheWrite12hTokens",
        "outputTokens" = "outputTokens" + excluded."outputTokens",
        "embeddingTokens" = "embeddingTokens" + excluded."embeddingTokens",
        "costNanodollars" = "costNanodollars" + excluded."costNanodollars"
    `;
  }
}
