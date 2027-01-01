import { injectable } from 'inversify';

import { PrismaClient } from '../generated/prisma/client.js';
import type { MessageUsageModel } from '../generated/prisma/models/MessageUsage.js';

@injectable()
export class MessageUsageRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async increment({
    messageId,
    kind,
    ...delta
  }: Omit<MessageUsageModel, 'recordedAt'>): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO "MessageUsage" (
        "messageId", "kind", "recordedAt", "inputTokens", "cachedInputTokens", "cacheWrite30mTokens",
        "cacheWrite12hTokens", "outputTokens", "embeddingTokens", "costNanodollars"
      ) VALUES (
        ${messageId}, ${kind}, ${new Date().toISOString()},
        ${delta.inputTokens}, ${delta.cachedInputTokens}, ${delta.cacheWrite30mTokens},
        ${delta.cacheWrite12hTokens}, ${delta.outputTokens}, ${delta.embeddingTokens}, ${delta.costNanodollars}
      )
      ON CONFLICT ("messageId", "kind") DO UPDATE SET
        "recordedAt" = excluded."recordedAt",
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
