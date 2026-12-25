# Ask the assistant to use a tool

Ask Parmelae to report or change its identity and model, provide progress, tell the time or roll dice. Later answers show whether a change took effect.

## Sub-features

- `tool-identity` Choose a persona for one chat.
- `tool-model` Choose the model across chats.
- `tool-time` Check Swiss local time.
- `tool-progress` Receive a progress update.
- `tool-dice` Play Telegram dice games.

## How to get to it (user POV)

- Mention Parmelae in a group to query or change its identity or model. Ask again in another group.
- Ask for the local time, progress before a final answer or a Telegram dice game.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md). Start with Schi Parmelä. The journeys control the clock, dice rolls and requested tool calls.

- **tool-identity.** Switch to Emulator, try Ghost and query the identity in two groups. Run `bun test scripts/verification/conversation.test.ts scripts/verification/eligibility.test.ts`. The selected chat keeps Emulator after rejection. The other group retains Schi Parmelä. Compare the offered tools.
- **tool-model.** Switch to Terra, try an invalid model name and ask which model is active. Run `bun test scripts/verification/conversation.test.ts scripts/verification/eligibility.test.ts`. Both groups use `gpt-6.1-terra` after the switch. Rejection leaves the last valid choice intact.
- **tool-time.** Mention the bot and ask the time. Run `bun test scripts/verification/model.test.ts`. Match the announcement and stored time to the next model request. The final answer targets the question. A missing or unused turn must be diagnosed.
- **tool-progress.** Send `@TestBot time and roll` and watch for progress. Run `bun test scripts/verification/conversation.test.ts`. The progress message arrives without a reply target or announcement. Only the final answer replies to the sender.
- **tool-dice.** Send `@TestBot time and roll` and `@TestBot play five games`. Run `bun test scripts/verification/conversation.test.ts`. Check each visible roll and the game-specific result returned to the model.

## Gotchas

Identity selection belongs to the chat. Model selection affects other chats in the installation. The simulated roll is fixed. The tool interprets the Telegram value according to the game.
