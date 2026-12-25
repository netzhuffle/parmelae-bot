# Reach Parmelae in Telegram

Parmelae chooses how to respond based on the message, who sent it and where it arrived. Some messages should receive no reply.

## Sub-features

- `route-command` Get command help or a missing-target prompt.
- `route-quote` Comment on a specific text.
- `route-address` Address the bot or continue its reply.
- `route-echo` Echo a second author or substitute a nickname.
- `route-random` Receive a spontaneous response or silence.
- `route-sticker` Look up or repeat a sticker.
- `route-welcome` Welcome new members.
- `route-underscore` Address a bot with an underscore in its name.

## How to get to it (user POV)

- In a group or private chat, enter an addressed command or mention. Use Telegram’s Reply to quote text or continue a bot response.
- Type `<Spitzname>`, repeat someone’s message or sticker, or send ordinary chat text.
- Send a sticker directly to the bot or add a member to a group.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md). The journeys supply quoted messages, distinct authors, new members and controlled random draws.

- **route-command.** Send `/info@TestBot`, `/unknown@TestBot` and `/comment@TestBot` without a quote. Run `bun test scripts/verification/commands.test.ts`. Each allowed command gets one linked reply without a model call. The denied group gets none.
- **route-quote.** Reply to Bob’s text with `/comment@TestBot` and then with just `@TestBot`. Run `bun test scripts/verification/routing.test.ts scripts/verification/entries.test.ts`. Both turns use Bob’s quote and skip unrelated chatter. Tool announcements appear inline. A bare text mention without a target asks for one. The same mention as a photo caption sends the photo to the model.
- **route-address.** Mention `@TestBot` with a question or `<Spitzname>`, reply to the bot without mentioning it, and try a private message. Run `bun test scripts/verification/routing.test.ts scripts/verification/entries.test.ts`. The mention wins over nickname substitution. Replies target each allowed prompt. Neither the denied group nor the denied private chat triggers a model turn.
- **route-echo.** Repeat `Echo` as Alice then Bob. Send `<Spitzname>` as both authors. Run `bun test scripts/verification/routing.test.ts`. Only the second author triggers the echo. The first nickname gets `Gummy Worm`, the repeated one stays literal.
- **route-random.** Send ordinary text in allowed and denied groups. Run `bun test scripts/verification/routing.test.ts`. At draw 0.75 both stay silent. At zero the allowed group gets text and the denied group gets a sticker. Only the text triggers a model turn.
- **route-sticker.** Send a sticker privately in both chats, repeat matching and different stickers, then repeat text across groups. Run `bun test scripts/verification/routing-defects.test.ts`. Check for a private ID and an echo only for matching stickers in one chat. Report missing IDs, placeholder collisions and cross-chat echoes as known failures.
- **route-welcome.** Add members to the group and try both text and sticker greetings. Run `bun test scripts/verification/routing-defects.test.ts`. Check each newcomer gets a greeting. Report the recorded membership failures for both variants.
- **route-underscore.** Send `@offline_fixture_bot hello`. Run `bun test scripts/verification/routing-defects.test.ts`. Expect a model turn and a reply. Report the known missed mention.

## Gotchas

The allowlist governs specific strategies. It does not suppress random stickers. A denied message can still be stored. The defect run checks missed mentions for usernames with underscores, missing sticker IDs, placeholder collisions, cross-chat repetition and failed member insertion. Verify both welcome variants separately.
