# Recover from an unknown command

## Sub-features

The bot says it does not recognize the command. The denied chat must skip the command.

## How to get to it (user POV)

Send `/unknown@TestBot` as a standalone message in the group.

## Driving it with Bun

Run `bun .agents/skills/verify-parmelae/drive.ts`. Find `/unknown@TestBot` in the transcript. Check the single German reply and the following denial confirmation.

## Gotchas

Choose a new unregistered name if unknown becomes a command.
