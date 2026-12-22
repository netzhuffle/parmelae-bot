---
name: verify-parmelae
description: Exercise Parmelae Telegram command replies offline when changing CommandReplyStrategy, CommandService or chat eligibility.
---

Install dependencies with `bun install --frozen-lockfile` on a fresh checkout.

## Drive

Run this block once per change in the same shell.

```sh
proof=$(mktemp -d)
echo "$proof"
bun .agents/skills/verify-parmelae/drive.ts > "$proof/commands.log" 2>&1 && cat "$proof/commands.log"
```

## Evidence

Require exit 0 and inspect commands.log even on failure. Keep the path and input, reply and denial lines for each case. This covers parsed message handling only. Ingress, strategy selection, persistence, AI and Telegram delivery need separate evidence.

Confirm `test -s "$proof/commands.log"`. Use an unregistered command if `unknown` becomes a command. The comment fixture lacks a reply target. Exercising generation requires a target and AI service.
