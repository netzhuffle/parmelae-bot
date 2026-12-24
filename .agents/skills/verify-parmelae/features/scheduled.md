# Schedule a reminder or receive an old-message reply

## Sub-features

Reminder scheduling, restart recovery, daily retention and occasional replies to expired messages.

## How to get to it (user POV)

Ask for a group reminder after another participant supplies context. Leave eligible text in several chats long enough for cleanup.

## Driving it with Bun

```sh
bun test scripts/verification/{reminder,retention,eligibility,replay}.test.ts
bun test scripts/verification/{deadline,recovery}-defects.test.ts
```

Check the stored deadline, scheduling announcement, tool output and answer to Alice. Restart, advance 599999 ms and require silence. Advance 1 ms, require one delivery and an empty queue, then advance further. Compare the replay. At cleanup, check which rows expire while Telegram retains the originals. Check eligible replies, suppressed candidates and the next cycle.

## Gotchas

Advance virtual time explicitly. Cleanup removes rows older than seven days. For a possible reply, use 100 to 1,999 characters from an allowed chat without a primary bot mention or primary bot author. Force the draw to zero and check at most one reply per chat. The normal reminder restarts well before the deadline. The defect checks exercise a restart with one second left and a repeated scheduling call after a failed model turn.
