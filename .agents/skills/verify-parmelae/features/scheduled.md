# Schedule a reminder or receive an old-message reply

A group can ask for a reminder that survives restart. Parmelae may also reply to an old message once it is more than seven days old.

## Sub-features

- `schedule-send` Schedule a group reminder.
- `schedule-restart` Receive one reminder after restart.
- `schedule-invalid` Handle an invalid scheduling request.
- `schedule-retry` Detect early or duplicate delivery.
- `schedule-comment` Schedule a reminder while commenting on a quoted message.
- `schedule-announcement` Replay a request after Telegram fails to confirm a send.
- `schedule-retain` Keep stored history after the daily reply check.
- `schedule-reply` Receive an autonomous reply.

## How to get to it (user POV)

- Ask for a timed reminder in a group after another user supplies context. Leave the chat idle through the deadline.
- Leave older messages in several groups for over a week. Look for a reply to an older message.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md) and the fresh virtual clock. The journeys supply old messages, reminder requests and draws. Advance simulated time without sleeping.

- **schedule-send.** Have Bob supply context and Alice request a reminder in ten minutes. Run `bun test scripts/verification/reminder.test.ts`. Check the schedule announcement, stored deadline, result in the second model turn and final confirmation linked to Alice’s message.
- **schedule-restart.** Restart well before the group reminder is due and wait in virtual time. Run `bun test scripts/verification/reminder.test.ts`. At 599,999 ms there is no delivery. One millisecond later the message appears once and the queue is empty. Advancing again adds no duplicate. Replay reproduces the whole state.
- **schedule-invalid.** Ask for a reminder whose model call supplies invalid arguments. Run `bun test scripts/verification/recovery.test.ts`. The model receives the error. The chat sees no schedule announcement and the queue stays empty.
- **schedule-comment.** Have Alice use `/comment` on Bob’s message twice. Run `bun test scripts/verification/reminder.test.ts`. Each command creates a separate reminder for Alice and announces it once in a separate message.
- **schedule-announcement.** Run `bun test scripts/verification/reminder-announcement.test.ts`. Replay a mention and a `/comment` after restart. If Telegram rejects the announcement with a 403, the bot retries it. A 500 leaves the outcome uncertain, so the bot skips that attempt. To reject the final `/comment` reply after a successful announcement, set `allowUpdateFailure: true` on that scripted `sendMessage` rejection. Replay sends the reply without repeating the announcement. Each reminder arrives once at its original deadline.
- **schedule-retry.** Try parallel duplicates, replay the same Telegram update after restart, and reject a model follow-up after scheduling. Run `bun test scripts/verification/reminder.test.ts`. Expect a result for each call and one announcement and delivery per distinct reminder. Only the successful turn links the announcement to the final reply.
- **schedule-retain.** Leave messages across several groups through two daily reply checks. Run `bun test scripts/verification/retention.test.ts`. Original messages stay in stored history and Telegram. A message exactly seven days old becomes eligible at the next check.
- **schedule-reply.** Leave eligible text alongside short messages, mentions, bot replies, long text and messages in a denied chat. Run `bun test scripts/verification/retention.test.ts scripts/verification/eligibility.test.ts`. Check the selected parent and at most one reply per eligible chat. Excluded messages receive none.

## Gotchas

Advance virtual time explicitly. Each daily check considers messages that crossed the seven-day threshold since the previous check. The first check covers one day. For a possible reply, use 100 to 1,999 characters from an allowed chat without a primary bot mention or primary bot author. Force the draw to zero and check at most one reply per chat. The normal reminder restarts well before the deadline.
