# Attribute spend by generation

Attribute each generation and all its nested calls to the triggering Telegram message and its sender, excluding Parmelae itself. The trigger determines direct or indirect spend for the whole generation because the conversation endpoint, quoted authors and tools can all differ from what initiated the work. A later spontaneous reply can therefore add indirect spend to a message that already has direct spend.

Collect OpenAI usage at the HTTP boundary so nested calls and retries are visible even when a tool discards usage. Count separate calls on replay and suppress duplicate observations of the same call in memory. Log measurement and storage failures while allowing replies to continue. Totals are best effort and can be incomplete after a failure. The bot remembers the last 4,096 provider IDs. A duplicate can count again after eviction or a restart.

Store cumulative token counts and costs in the database, split by direct and indirect spend. Separate quantities that OpenAI prices differently. Calculate each contribution in integer USD nanodollars using the rates in code at the time of the call so price changes preserve historical totals. This gives up the ability to reconstruct individual calls or distinguish specific triggers within a category. SerpAPI is on the free plan and contributes no monetary spend.

Tracking starts at deployment, including new work on older messages. Historical messages lack the usage data needed for a backfill.

## Aggregation

Create a `MessageUsage` row on first use. Each contribution updates the counters and sets `recordedAt` to the current UTC time in one atomic write. Each spend category retains only its latest contribution time. The primary key is `(messageId, kind)`, where `messageId` references `Message.id` and `kind` is `DIRECT` or `INDIRECT`. Sum rows by `Message.fromId` for user totals to avoid maintaining a second set of counters that could drift.

Use BigInt counters for mutually exclusive `inputTokens` (ordinary input), `cachedInputTokens`, `cacheWrite30mTokens`, `cacheWrite12hTokens`, `outputTokens` and `embeddingTokens`. Add all monetary contributions to `costNanodollars` (BigInt). For Flare, apply separate text and image input rates before combining their token counts in the existing counters. Price each call before combining usage across models.

## Pricing coverage

Require complete pricing through TypeScript for every configured chat model, embedding model and image configuration. Bind each client to its typed pricing entry so adding an unpriced configuration fails `bun check`. This enforces coverage while rate accuracy and updates remain a maintenance responsibility.
