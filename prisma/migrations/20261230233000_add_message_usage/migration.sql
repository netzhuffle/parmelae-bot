CREATE TABLE "MessageUsage" (
    "messageId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('DIRECT', 'INDIRECT')),
    "recordedAt" DATETIME NOT NULL,
    "inputTokens" BIGINT NOT NULL,
    "cachedInputTokens" BIGINT NOT NULL,
    "cacheWrite30mTokens" BIGINT NOT NULL,
    "cacheWrite12hTokens" BIGINT NOT NULL,
    "outputTokens" BIGINT NOT NULL,
    "embeddingTokens" BIGINT NOT NULL,
    "costNanodollars" BIGINT NOT NULL,

    PRIMARY KEY ("messageId", "kind"),
    CONSTRAINT "MessageUsage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
