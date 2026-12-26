# Follow a conversation and watch delivery

A reply should follow the right conversation, reflect shared media and reach the intended sender even when requests overlap or delivery fails.

## Sub-features

- `chat-thread` Follow the selected reply chain.
- `chat-input` Read formatting and attachments.
- `chat-overlap` Keep simultaneous replies separate.
- `chat-stream` Watch a formatted answer arrive.
- `chat-delivery` Handle rejection or an empty answer.
- `chat-retry` Handle an interrupted response without repeating tools.
- `chat-draft` Keep tool text out of drafts.

## How to get to it (user POV)

- Choose Reply on an earlier message in a thread with multiple authors and bots. Send another question while an answer is pending.
- Send formatted text or share media with a caption.
- Mention the bot to request an answer and watch drafts, retries and final delivery.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md). The journeys supply the second bot, message history, synthetic files, stream timing and Telegram errors.

- **chat-thread.** Reply to an older message across chatter, include a message from OtherBot and quote a parent absent from stored history. Run `bun test scripts/verification/context.test.ts scripts/verification/replay.test.ts`. Check chat-local reply targets, speaker roles and omitted intervening text. Replay must preserve the second bot’s identity.
- **chat-input.** Send bold text, long text, a captioned photo, video and sticker previews, and other attachments. Run `bun test scripts/verification/entries.test.ts scripts/verification/media.test.ts scripts/verification/eligibility.test.ts`. Inspect the largest photo, previews, captions and textual attachment descriptions in model input. Plain text of 2,000 characters or more stays stored but drops out of the model conversation. Images and tool calls bypass this length filter.
- **chat-overlap.** Send Alice’s question and Bob’s before the first answer arrives. Run `bun test scripts/verification/overlap.test.ts scripts/verification/replay.test.ts`. Release Bob first. Both Telegram replies and stored links point to the correct questions, including after replay.
- **chat-stream.** Ask for a streamed reply, then a reply over the length limit. Run `bun test scripts/verification/media.test.ts`. Drafts appear at 30 and 75 ms. Only the final answer persists. The oversized final leaves only the question.
- **chat-delivery.** Ask `@TestBot ready?` during parse errors, ask the bot to count during rate limiting and send `@TestBot hello` with a blank model response. Run `bun test scripts/verification/delivery.test.ts scripts/verification/fallback.test.ts`. Escaped retries and the blank-answer fallback each persist once. A rejected draft permits final delivery. Two rejected final attempts leave only the question.
- **chat-retry.** Interrupt a streamed tool follow-up while another chat is active. Reject a request before output and another after an intermediate answer. Run `bun test scripts/verification/recovery.test.ts`. The draft resets without disturbing the other chat. A model request can retry twice. A failed graph ends with one error and never restarts. The intermediate answer appears once in chat and history.
- **chat-draft.** Watch a streamed answer after a tool call. Run `bun test scripts/verification/recovery.test.ts`. Check for assistant text alone. Check the stored tool result and final reply separately.

## Gotchas

`seed` adds Telegram history without invoking Parmelae. Use `send` to replay real processing. After a stored chain ends, earlier messages in the same chat can still enter context. OtherBot’s message appears as user input to TestBot. Drafts are events.
