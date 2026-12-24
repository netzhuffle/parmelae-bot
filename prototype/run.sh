#!/bin/bash
set -euo pipefail
export PATH="$HOME/.bun/bin:$PATH"
cd "$(dirname "$0")"
run=$(mktemp -d "$PWD/run.XXXXXX")
control="$run/control"
cli() { bun cli.ts "$@"; }
cleanup() {
  if [[ -n "${worker_pid:-}" ]] && kill -0 "$worker_pid" 2>/dev/null; then
    kill "$worker_pid" 2>/dev/null || true
    wait "$worker_pid" 2>/dev/null || true
  fi
  rm -rf -- "$control"
}
trap cleanup EXIT

printf 'Evidence %s\n' "$run"
exec > "$run/transcript.txt" 2>&1
echo 'Start a separate session worker and wait for read-only readiness.'
bun cli.ts worker "$control" "$run/exploration" > "$run/worker.log" 2>&1 &
worker_pid=$!
for i in {1..100}; do
  if ready=$(cli status "$control" 2>/dev/null); then break; fi
  sleep 0.02
done
printf '%s\n' "$ready" | tee "$run/ready.json"
session=$(jq -er 'select(.phase == "ready") | .id' "$run/ready.json")
cli send "$control" "$session" Bob m1 'The blue folder is on the shelf.'
cli send "$control" "$session" Alice m2 '@Parmelae remind me about it.'
cli status "$control" | tee "$run/waiting.json"
request=$(jq -er 'select(.phase == "waiting") | .pending.id' "$run/waiting.json")
echo 'Reject a command addressed to another session.'
if cli reply "$control" unrelated "$request" 'Incorrect session.' >"$run/wrong-session.txt" 2>&1; then
  exit 1
fi
cat "$run/wrong-session.txt"
cli status "$control" >"$run/still-waiting.json"
cmp "$run/waiting.json" "$run/still-waiting.json"
echo 'Supply the manually chosen model response from a new command.'
cli reply "$control" "$session" "$request" 'I’ll remind you about the blue folder.'
cli status "$control" | tee "$run/settled.json"
jq -e '.phase == "settled" and .output.replyTo == "m2"' "$run/settled.json" >/dev/null
echo 'Stop the worker and confirm the control directory and process are gone.'
cli stop "$control" "$session"
wait "$worker_pid"
if kill -0 "$worker_pid" 2>/dev/null || [[ -e "$control" ]]; then exit 1; fi
unset worker_pid
if cli status "$control" > "$run/stopped-status.txt" 2>&1; then exit 1; fi
cat "$run/stopped-status.txt"

echo 'Try the same manual response with an in-process session owned by one invocation.'
inline_reply() {
  for i in {1..100}; do
    if rg -q 'model.request' "$run/inline/events.jsonl" 2>/dev/null; then
      if cli status "$run/inline/control" > "$run/inline-independent-status.txt" 2>&1; then return 1; fi
      printf '%s\n' 'I’ll remind you about the blue folder.'
      return
    fi
    sleep 0.02
  done
  return 1
}
inline_reply | cli inline "$run/inline" | tee "$run/inline-console.txt"
cat "$run/inline-independent-status.txt"
jq -se 'map(.kind) == ["ready","model.request","telegram.delivery","stopped"]' "$run/inline/events.jsonl" > /dev/null

recording="$run/exploration/inputs.jsonl"
echo 'Replay the saved inputs through fresh in-process TypeScript and JSON scenarios.'
for mode in typed json; do
  cli replay "$mode" "$recording" "$run/replay-$mode" scenario.json | tee "$run/$mode-clean.jsonl"
  replay_session=$(jq -er 'select(.kind == "ready") | .payload.id' "$run/replay-$mode/events.jsonl")
  [[ "$replay_session" != "$session" ]]
  jq -ce 'select(.kind == "ready" or .kind == "stopped")' "$run/replay-$mode/events.jsonl"
done
cmp "$run/typed-clean.jsonl" "$run/json-clean.jsonl"
echo 'Replay again with only the recorded model reply changed.'
jq -c 'if .kind == "reply" then .text = "I’ll remind you about the red folder." else . end' "$recording" > "$run/changed-inputs.jsonl"
for mode in typed json; do
  if cli replay "$mode" "$run/changed-inputs.jsonl" "$run/changed-$mode" scenario.json > "$run/$mode-changed.jsonl"; then
    exit 1
  fi
  jq -se 'map(select(.pass == false) | .assertion) == ["reply-text"]' "$run/$mode-changed.jsonl" >/dev/null
  cat "$run/$mode-changed.jsonl"
  jq -se 'last.kind == "stopped"' "$run/changed-$mode/events.jsonl" >/dev/null
done
cmp "$run/typed-changed.jsonl" "$run/json-changed.jsonl"
echo 'Compare how the two formats reject the same assertion name typo.'
sed '/equals: .I’ll/s/reply-text/reply-txet/' scenario.ts > "$run/bad.ts"
sed 's/reply-text/reply-txet/g' scenario.json > "$run/bad.json"
if bun check --no-pretty "$run/bad.ts" > "$run/typed-typo.txt" 2>&1; then exit 1; fi
if cli replay json "$recording" "$run/bad-json" "$run/bad.json" > "$run/json-typo.txt" 2>&1; then exit 1; fi
rg -q "reply-txet" "$run/typed-typo.txt"
rg -q "reply-txet" "$run/json-typo.txt"
cat "$run/typed-typo.txt" "$run/json-typo.txt"
[[ ! -e "$run/bad-json" ]]
echo 'PASS'
