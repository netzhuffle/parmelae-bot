---
name: verify-parmelae
description: Verify Parmelae’s Telegram replies, model context, tools, streaming and scheduled work offline. Use for behavior changes, reproductions and interactive debugging.
---

# Verify Parmelae

Read the [feature map](features/README.md). Select every relevant entry point, including silence and rejection cases. Use synthetic input only. This exercises the real application and SQLite behind simulated Telegram, model, provider and command boundaries. Polling health and live model quality require separate verification.

## Launch

Run from the repository root with the Bun version in `.bun-version`. Linux needs `libseccomp.so.2`. macOS needs permission to start `sandbox-exec`. If a nested sandbox refuses launch, use an authorized host shell. Keep the worker guards enabled.

```sh
export PATH="$HOME/.bun/bin:$PATH"
bun install --frozen-lockfile
bunx prisma generate
export PARMELAE_EVIDENCE_DIR="$(mktemp -d)"
echo "$PARMELAE_EVIDENCE_DIR"
```

Each automated journey starts a fresh installation and checks readiness after migration. For interactive use keep this shell alive across commands. The mailbox path must be new.

```sh
cli=scripts/verification/cli.ts
box="$PARMELAE_EVIDENCE_DIR/mail"
bun "$cli" launch "$box" > "$PARMELAE_EVIDENCE_DIR/start.json" &
controller=$!
```

Wait for one JSON line in `start.json` with `receipt.type` equal to `ready`. Read its `id` and `evidenceDir`. The shell examples use `jq`.

```sh
id=$(jq -er .id "$PARMELAE_EVIDENCE_DIR/start.json")
run=$(jq -er .evidenceDir "$PARMELAE_EVIDENCE_DIR/start.json")
```

## Doctor

```sh
bun "$cli" doctor "$box" "$id"
```

Require the matching ID and a ready receipt with virtual time. Check again after surprises. A failed worker can exit and remove its mailbox. Keep its evidence and launch a new installation.

## Drive

```sh
bun test scripts/verification/reminder.test.ts
bun run test:verification
bun run checks
```

The last command adds repository checks and the independent allowlist suite. Known failures run separately. Report them even when the gate succeeds. Treat a changed failure or an unexpected pass as a reason to investigate.

For a manual reply, inspect the request before answering. Use the returned turn ID. The first request in an empty installation is 1.

```sh
bun "$cli" act "$box" "$id" '{"type":"send","input":{"text":"@TestBot hello"}}'
bun "$cli" inspect "$box" "$id"
bun "$cli" act "$box" "$id" '{"type":"answer","id":1,"response":{"chunks":["Hello"," Alice"]}}'
bun "$cli" inspect "$box" "$id"
```

A waiting receipt lists held turns and absolute virtual deadlines. Answer a turn or advance by the difference from the doctor's `now` in milliseconds. A settled action may leave future reminders. See [actions](../../../scripts/verification/protocol.ts) and [response scripts](../../../scripts/verification/model.ts) for tool calls, delays and errors. Automated plans reject extra calls and unused responses by default.

## Evidence

Compare `messages` and Telegram `events` with `history`, `reminders`, `turns`, `external` and `commands`. Check actual send counts, reply targets, model roles and omissions, tool results and durable effects. Keep the run path and first divergence. Read `timeline.txt`, then `events.jsonl`, `state.json` and `worker.log`. A hard worker exit may leave only earlier observations. Automated journeys record `assertions.json` under their journey directories. Without the export, routine successful journeys discard details.

## Cleanup

```sh
bun "$cli" close "$box" "$id"
wait "$controller"
test -s "$run/events.jsonl"
test ! -e "$(jq -er .scratch "$run/installation.json")"
bun scripts/verification/replay.ts "$run"
```

If the client fails while the controller still runs, terminate only that controller PID and wait for it. Preserve the evidence directory. Replay uses the recorded installation settings and actions in a new worker. Add independent expectations before treating a replay as regression coverage.

Use `restart` on a settled session to keep Telegram and SQLite. Use `reset` to start empty and replace both `id` and `run` from its reply. Each installation has its own replay directory.
