# Ask for a comment without selecting a message

## Sub-features

The bot asks you to reply to a text message. The denied chat must skip the command.

## How to get to it (user POV)

Send `/comment@TestBot` as a standalone message in the group.

## Driving it with Bun

Run `bun .agents/skills/verify-parmelae/drive.ts`. Find `/comment@TestBot` in the transcript. Check the single German reply and the following denial confirmation.

## Gotchas

The fixture has no reply target. Generating a comment on an actual message requires a separate target and AI service.
