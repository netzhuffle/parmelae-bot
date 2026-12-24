# Ask the assistant to use a tool

## Sub-features

Identity and model queries and changes, intermediate answers, local time and dice games.

## How to get to it (user POV)

Ask Parmelae which identity or model it uses, request a change and ask again in another chat. Ask for Swiss time, dice or progress before a final answer.

## Driving it with Bun

```sh
bun test scripts/verification/{model,conversation,eligibility}.test.ts
```

Inspect the selected model and tool list. Match tool announcements to stored calls, results and the next model input. The intermediate answer skips the announcement. Its untargeted progress message has no stored call metadata, while the next model request carries the call and result. Compare allowed changes with rejected names. Check that intermediate messages stay separate from the final reply and that dice results match each game's scoring.

## Gotchas

Identity selection belongs to the chat. Model selection affects other chats in the installation. The simulated roll is fixed. The tool interprets the Telegram value according to the game.
