import { AsyncLocalStorage } from 'node:async_hooks';

import { inject, injectable } from 'inversify';
import type { ClientOptions } from 'openai';
import { Stream } from 'openai/streaming';
import { z } from 'zod';

import { ErrorService } from './ErrorService.js';
import type { SpendKind } from './generated/prisma/enums.js';
import { type Price, priceResponse } from './OpenAiPricing.js';
import { MessageUsageRepository } from './Repositories/MessageUsageRepository.js';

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

function observeBody(body: ReadableStream<Uint8Array>) {
  let observer: ReadableStreamDefaultController<Uint8Array> | undefined;
  const copy = new ReadableStream<Uint8Array>({
    start(controller) {
      observer = controller;
    },
    cancel() {
      observer = undefined;
    },
  });
  const forward = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      observer?.enqueue(chunk);
    },
    flush() {
      observer?.close();
    },
  });
  void body.pipeTo(forward.writable).catch((cause: unknown) => observer?.error(cause));
  return { copy, body: forward.readable };
}

async function readResponse(response: Response): Promise<unknown> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return response.json();
  for await (const event of Stream.fromSSEResponse<unknown>(response, new AbortController())) {
    if (!event || typeof event !== 'object' || !('response' in event)) continue;
    const terminal = terminalEvent.safeParse(event);
    if (terminal.success) return terminal.data.response;
  }
  throw new Error('OpenAI stream ended without usage');
}

@injectable()
export class MessageUsageService {
  private readonly generation = new AsyncLocalStorage<Generation>();
  private readonly seen = new Set<string>();

  constructor(
    @inject(MessageUsageRepository) private readonly repository: Pick<
      MessageUsageRepository,
      'increment'
    >,
  ) {}

  async track<T>(messageId: number, kind: SpendKind, generate: () => Promise<T>): Promise<T> {
    const observations: Promise<void>[] = [];
    try {
      return await this.generation.run({ messageId, kind, observations }, generate);
    } finally {
      await Promise.all(observations);
    }
  }

  fetchFor(price: Price, send: NonNullable<ClientOptions['fetch']> = fetch) {
    return async (input: Request | URL | string, init?: RequestInit) => {
      const generation = this.generation.getStore();
      const response = await send(input, init);
      if (!response.ok) return response;
      if (!generation || !response.body) {
        ErrorService.log(
          new Error(
            !generation
              ? 'OpenAI request outside a generated reply'
              : 'Missing OpenAI response body',
          ),
        );
        return response;
      }
      const { copy, body } = observeBody(response.body);
      generation.observations.push(
        this.record(generation, new Response(copy, response), price).catch((cause: unknown) =>
          ErrorService.log(new Error('Failed to record OpenAI usage', { cause })),
        ),
      );
      return new Response(body, response);
    };
  }

  private async record({ messageId, kind }: Generation, response: Response, price: Price) {
    const payload = await readResponse(response);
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
    await this.repository.increment({ messageId, kind, ...delta });
  }
}
