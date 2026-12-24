# Parmelae verification map

Use the [launch and doctor steps](../SKILL.md) before driving a feature. The default group is −42, the other allowed group is −44 and −43 is denied. Alice is user 2 and Bob is user 3. Private chat 2 is allowed and 3 is denied.

| User action                                                      | Recipe                                       |
| ---------------------------------------------------------------- | -------------------------------------------- |
| Address the bot, quote a message, join a group or send a sticker | [Routing](routing.md)                        |
| Continue a thread, share media or watch a draft                  | [Conversation and delivery](conversation.md) |
| Change identity or model, ask the time or roll dice              | [Assistant tools](tools.md)                  |
| Request a search, page summary, image or Minecraft operation     | [External services](services.md)             |
| Schedule a reminder or receive a reply to an old message         | [Scheduled work](scheduled.md)               |

Run `bun run test:known` for all recorded product defects. A passing reproduction confirms that the defect is still present.
