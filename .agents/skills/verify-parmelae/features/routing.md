# Reach Parmelae in Telegram

## Sub-features

Commands, quoted comments, mentions, replies, nickname substitution, repetition, random replies, private sticker IDs and welcomes.

## How to get to it (user POV)

Send `/info@TestBot`, an unknown command or `/comment@TestBot`. Try the comment command and a bare `@TestBot` with and without a quoted message. Mention the bot with a question or reply to its message. Send `<Spitzname>`, repeat another user's text or sticker, send a sticker privately or add group members.

## Driving it with Bun

```sh
bun test scripts/verification/{commands,routing,entries}.test.ts
bun test scripts/verification/routing-defects.test.ts
```

Expect one targeted reply and no model turn for info, unknown commands and comments without a target. Quoted comments call the model with the quoted content. Check which trigger won when a mention competes with nickname substitution. Compare forced random text, stickers and silence in both allowed and denied chats.

## Gotchas

The allowlist governs specific strategies. A denied message can still be stored. The defect run checks missed mentions for usernames with underscores, missing sticker IDs, placeholder collisions, cross-chat repetition and failed member insertion. Verify both welcome variants separately.
