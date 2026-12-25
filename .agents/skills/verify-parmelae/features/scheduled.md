# Schedule a reminder or receive an old-message reply

A group can ask for a reminder that survives restart. Parmelae may also reply to an old message when it forgets stored history.

## Sub-features

- `schedule-send` Schedule a group reminder.
- `schedule-restart` Receive one reminder after restart.
- `schedule-invalid` Handle an invalid scheduling request.
- `schedule-retry` Detect early or duplicate delivery.
- `schedule-retain` Forget old history while preserving Telegram messages.
- `schedule-reply` Receive an autonomous reply.

## How to get to it (user POV)

- Ask for a timed reminder in a group after another user supplies context. Leave the chat idle through the deadline.
- Leave older messages in several groups through daily cleanup. Look for a reply to an expired message.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md) and the fresh virtual clock. The journeys supply old messages, reminder requests and draws. Advance simulated time without sleeping.

- **schedule-send.** Have Bob supply context and Alice request a reminder in ten minutes. Run `bun test scripts/verification/reminder.test.ts`. Check the schedule announcement, stored deadline, result in the second model turn and final confirmation linked to Alice’s message.
- **schedule-restart.** Restart well before the group reminder is due and wait in virtual time. Run `bun test scripts/verification/reminder.test.ts`. At 599,999 ms there is no delivery. One millisecond later the message appears once and the queue is empty. Advancing again adds no duplicate. Replay reproduces the whole state.
- **schedule-invalid.** Ask for a reminder whose model call supplies invalid arguments. Run `bun test scripts/verification/recovery.test.ts`. The next model turn contains the stored error and no reminder is scheduled.
- **schedule-retry.** Restart one second before delivery and separately retry a failed turn after scheduling. Run `bun test scripts/verification/deadline-defects.test.ts scripts/verification/recovery-defects.test.ts`. Require one on-time delivery per request. Report the known early delivery and repeated scheduling separately.
- **schedule-retain.** Leave messages across several groups through two cleanup cycles. Run `bun test scripts/verification/retention.test.ts`. Expired rows disappear from stored history. Original messages remain visible in Telegram.
- **schedule-reply.** Leave eligible text alongside short messages, mentions, bot replies, long text and messages in a denied chat. Run `bun test scripts/verification/retention.test.ts scripts/verification/eligibility.test.ts`. Check the selected parent and at most one reply per eligible chat. Excluded messages receive none.

## Gotchas

Advance virtual time explicitly. Cleanup removes rows older than seven days. For a possible reply, use 100 to 1,999 characters from an allowed chat without a primary bot mention or primary bot author. Force the draw to zero and check at most one reply per chat. The normal reminder restarts well before the deadline. The defect checks exercise a restart with one second left and a repeated scheduling call after a failed model turn.
