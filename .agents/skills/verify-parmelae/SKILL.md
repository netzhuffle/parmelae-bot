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

Each automated journey starts an isolated worker with synthetic credentials, an empty SQLite database and a virtual clock. It applies migrations and checks readiness before the first action. No Telegram login, provider keys, seed database or listening port is required. Automated recipes below manage their own cleanup.

For interactive use, keep this shell alive across commands. Use a new evidence directory and mailbox per concurrent controller. Run [Cleanup](#cleanup) on every exit path, including failed attempts.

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

Run this read-only check before driving the session and again after any surprise. Require the matching ID and a ready receipt with virtual time. If state is uncertain, reset or start fresh. A failed worker can exit and remove its mailbox. Keep its evidence and launch a new installation.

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

Expect one `Hello Alice` reply linked to the original question in Telegram and stored history. Confirm the model request ends with the user’s message.

A waiting receipt lists held turns and absolute virtual deadlines. Answer a turn or advance by the difference from the doctor's `now` in milliseconds. A settled action may leave future reminders. See [actions](../../../scripts/verification/protocol.ts) and [response scripts](../../../scripts/verification/model.ts) for tool calls, delays and errors. Automated plans reject extra calls and unused responses by default.

Before closing a settled session, use `bun "$cli" restart "$box" "$id"` to keep Telegram and SQLite. To start empty, use `bun "$cli" reset "$box" "$id"` and replace `id` and `run` with the returned `id` and `evidenceDir`. Repeat Doctor. Each installation has its own replay directory.

## Evidence

Drive Telegram updates through the real application. Use fixtures only at external boundaries and seed history only for preconditions. Save the command, stdout, stderr, exit status and recipe ID with the evidence. Read `actions.jsonl` alongside the resulting state. To check isolation, run `bun test scripts/verification/isolation.test.ts`. Require blocked process and network probes and zero requests at the loopback listener. The guards leave filesystem access available.

Compare `messages` and Telegram `events` with `history`, `reminders`, `turns`, `external` and `commands`. Check actual send counts, reply targets, model roles and omissions, tool results and durable effects. Keep the run path and first divergence. Read `timeline.txt`, then `events.jsonl`, `state.json` and `worker.log`. A hard worker exit may leave only earlier observations. Automated journeys record `assertions.json` under their journey directories. Without the export, routine successful journeys discard details.

## Cleanup

```sh
bun "$cli" close "$box" "$id"
wait "$controller"
test -s "$run/actions.jsonl"
test -s "$run/events.jsonl"
test ! -e "$box"
test ! -e "$(jq -er .scratch "$run/installation.json")"
bun scripts/verification/replay.ts "$run"
```

If launch or close fails, check whether the controller you started is still running. Only for that live job, run `kill -TERM "$controller"` and `wait "$controller"`. Verify the mailbox and recorded scratch directory are gone. Inspect any partial transcript before retrying. Preserve the evidence directory. Replay uses the recorded installation settings and actions in a new worker. Add independent expectations before treating a replay as regression coverage.
