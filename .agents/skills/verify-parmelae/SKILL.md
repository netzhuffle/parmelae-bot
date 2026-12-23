---
name: verify-parmelae
description: Exercise Parmelae Telegram command replies offline when changing CommandReplyStrategy, CommandService or chat eligibility.
---

## Launch

Use the Bun version in `.bun-version`. On a fresh checkout, run `bun install --frozen-lockfile` from the repo root. Each drive creates its own command strategy, service and synthetic chat in memory. The first captured info reply confirms readiness. No polling, tokens, database or shared ports are needed.

## Doctor

Run `bun -e 'import { CommandReplyStrategy } from "./src/ReplyStrategies/CommandReplyStrategy"; console.log(Bun.version, CommandReplyStrategy.name)'`. Expect the Bun version and CommandReplyStrategy.

## Drive

Read [the feature map](features/README.md). Run this block once per change in the same shell.

```sh
proof=$(mktemp -d)
echo "$proof"
bun .agents/skills/verify-parmelae/drive.ts > "$proof/commands.log" 2>&1 && cat "$proof/commands.log"
```

## Evidence

Require exit 0 and inspect commands.log even on failure. Keep the path and input, reply and denial lines for each case. The driver checks one reply to the original message and rejects the same command in another chat. It captures TelegramService.replyBotText and throws on AI generation. This covers parsed message handling only. Ingress, strategy selection, persistence, AI and Telegram delivery need separate evidence.

## Cleanup

The process exits after success or failure, releasing all fixtures. Keep the transcript and confirm `test -s "$proof/commands.log"`.
