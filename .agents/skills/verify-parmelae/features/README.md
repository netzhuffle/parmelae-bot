# Parmelae verification map

## Baseline preconditions

Use the [launch and doctor steps](../SKILL.md) before driving a feature. The default group is -42, the other allowed group is -44 and -43 is denied. Alice is user 2 and Bob is user 3. Private chat 2 is allowed and 3 is denied.

## Driving conventions

Run the literal Bun commands from the repository root with `PARMELAE_EVIDENCE_DIR` set. Each command drives the listed actions automatically in fresh, health-checked sessions. A shared test file can cover several IDs. Check each outcome separately. Use interactive mode to investigate a divergence.

## Proof and skip reporting

Record the recipe ID, entry point, command, output, exit status and evidence path together. Compare the input and Telegram result with stored history and relevant model requests. Report the attempted command and missing prerequisite for any unreachable entry point. Never count a different path as coverage. Preserve proof after cleanup.

## Feature entry contract

Start with a title and user-visible summary. List one ID per behavior, the Telegram entry points, then preconditions and a labeled action, command and observable outcome per ID. Finish with gotchas, including known failures.

## Features

| User action                                                      | Recipe                                       |
| ---------------------------------------------------------------- | -------------------------------------------- |
| Address the bot, quote a message, join a group or send a sticker | [Routing](routing.md)                        |
| Continue a thread, share media or watch a draft                  | [Conversation and delivery](conversation.md) |
| Change identity or model, ask the time or roll dice              | [Assistant tools](tools.md)                  |
| Request a search, page summary, image or Minecraft operation     | [External services](services.md)             |
| Schedule a reminder or receive a reply to an old message         | [Scheduled work](scheduled.md)               |

Run `bun run test:known` for all recorded product defects. A passing reproduction confirms that the defect is still present.
