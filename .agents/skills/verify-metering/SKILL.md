---
name: verify-metering
description: Verify OpenAI spend attribution when changing Telegram triggers, scheduled replies, model clients, paid tools, provider usage parsing, pricing or MessageUsage persistence.
---

# Check spend attribution

Every successful paid operation in the generated executions must contribute exactly once to the totals for the triggering Telegram message, its sender and the correct spend kind. A missed or misdirected charge makes a user's totals wrong even when delivery succeeds.

## Run

From the repository root use Bun 1.5.0 with the locked dependencies and generated Prisma client. On a fresh checkout run `bun install --frozen-lockfile` and `bunx prisma generate` first. Export `PATH="$HOME/.bun/bin:$PATH"` before Bun in each shell.

```sh
bun .agents/skills/verify-metering/check.ts
```

Require exit 0 and the final PASS line. The checker starts real application workers with disposable SQLite files and simulated external traffic. Use the host shell if the outer sandbox blocks macOS sandbox-exec. Keep the worker isolation from `verify-parmelae` enabled. A worker startup error is inconclusive.

## What the bound proves

- `matrix` exhausts four configured models, five immediate routes and all 13 ordered sequences of length zero through two over image, page summary and targeted browsing. The routes are a mention, a reply to Parmelae, a quoted comment command, a quoted username alone and a spontaneous reply. Each model switch is itself metered in another chat. Each model and route pair runs in a fresh worker with successive messages for its 13 sequences.
- `delayed` adds a week-later reply to a direct message for each model. The parallel image case runs two tool calls in one turn. `overlap` releases two users' two Sol turns each in all six orders preserving each user's turn order. It checks every release. These are completion orders, not all machine schedules.
- `scripts/verification/worker.ts` intercepts requests independently of the meter. `model.ts` supplies each completed turn with five ordinary input tokens, three cached reads, two short writes and one output. `external.ts` rejects unplanned HTTP calls. The checker counts observed models, embedding requests and image requests. Each embedding receipt supplies seven tokens. Each successful Flare response returns one base64 PNG with 12 text input tokens, four image input tokens and 100 output tokens. It contributes 3,092,000 nanodollars. Expected costs use separate fixed standard-rate totals in nanodollars. Free SerpAPI and local tools add no provider charge.
- The initial table is empty. Each successful observation adds its contribution to one key in a single SQLite upsert. If each call reaches that write once with the correct key and price, addition preserves the totals for any number of calls. The checker tests those premises within the bound by comparing all persisted totals with the independent cumulative sum after each scenario. Equal-value substitutions that cancel within one observation interval can be indistinguishable.

Chat responses have fresh IDs. Image and embedding fixtures omit provider IDs, so each successful request counts independently. Assume complete, consumed successful responses, working storage, no integer overflow and uninterrupted execution. The result covers the scripted payloads and configured clients. It cannot establish invoice accuracy, all response shapes, other service tiers, unbounded tool loops, arbitrary interleavings, retries, cancellations or future clients. For separate failure, duplicate, replay and pricing examples run `bun test src/MessageUsageService.test.ts scripts/verification/usage.test.ts`.

## Diagnose and challenge

Read the printed model, route or completion order and the SQLite diff. In the printed evidence directory inspect `events.jsonl`, `actions.jsonl` and `worker.log`. Check the simulated requests and fixture quantities before changing the oracle. A genuine discrepancy with valid receipts is a finding. Report the sequence and actual versus expected totals. Preserve the failing case.

In a disposable checkout replace `usage.fetchFor(imagePrices[image.model][image.quality][image.size])` with `globalThis.fetch` in `src/inversify.config.ts`. Run the same command. The parallel images must still be requested, but only 53,160 of 6,237,160 nanodollars reach SQLite. Restore the file and require the original result. Also challenge the chat and embedding bindings and change the delayed kind to DIRECT when modifying those paths.

## Keep coverage current

Compare your checkout with the last verified commit on `main`. If a shallow clone lacks the baseline, run `git fetch --unshallow origin main` first.

```sh
baseline=6d20bbb329f7d16dd66e4abdfa4ff3a722c64ef1
git diff "$baseline" -- src scripts/verification prisma bun.lock
git status --short --untracked-files=all
```

Run `bun test scripts/verification/pricing.test.ts` to check that TypeScript rejects unpriced replacements for the chat provider ID, embedding model, image model, quality and size.

The lexical inventory of known client constructors, credentials and fetch calls is a review alarm. It can match comments or miss aliases and new libraries. Trace new dependencies and outbound calls manually.

| Check                  | Production code under src                                                                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger and owner      | ReplyStrategyFinder.getHandlingStrategy, BotMentionReplyStrategy.handle, CommentReplyStrategy.handle, RandomizedGeneratedReplyStrategy.handle, GeneratedReplyDelivery.deliver, OldMessageReplyService.replyToMessage                                                       |
| Paid calls             | inversify.config.ts createContainer, AgentStateGraph/ModelNodeFactory.create, ChatGptService.generate, MessageGenerators/ImagePromptGenerator.generate and OldMessageReplyGenerator.generate, ImageService.generateImage, Tools/WebBrowserToolFactory.create and imageTool |
| Observation and totals | MessageUsageService.track, fetchFor, readResponse and record, OpenAiPricing.priceResponse, Repositories/MessageUsageRepository.increment, prisma/schema.prisma MessageUsage and Message.fromId                                                                             |

For intended changes update the operation alphabet, receipts, independent prices, inventory and bounds together. Check each new paid path with a bypass in a scratch copy. After a squash merge, use the landed commit on `main` as the next baseline. Confirm the mapping at that commit and rerun both the clean and broken variants before updating `baseline` in a follow-up.
