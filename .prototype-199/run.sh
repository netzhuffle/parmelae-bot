#!/usr/bin/env bash
set -u
export PATH="$HOME/.bun/bin:$PATH"
cd "$(dirname "$0")/.."
mkdir -p .prototype-199/evidence
scenario_failed=0
run() {
  local scenario="$1"
  shift
  local log=".prototype-199/evidence/$scenario.log"
  if env -i PATH="$PATH" TZ=UTC bun --no-env-file .prototype-199/compare.ts "$@" >"$log" 2>&1; then
    printf '%s PASS\n' "$scenario"
    jq -Rrc 'fromjson? | select(.event == "observed") | .data' "$log"
  else
    printf '%s ISSUES (%s)\n' "$scenario" "$log"
    tail -17 "$log" | cut -c1-350
    scenario_failed=1
  fi
}
if [ "${1:-}" = "intercept-only" ]; then
  run inject-intercept-scripted inject intercept scripted ok
  run poll-intercept-scripted poll intercept scripted ok
  run inject-intercept-scripted-malformed inject intercept scripted bad-model
  run inject-intercept-responses-fetch inject intercept responses-fetch ok
  run inject-intercept-responses-fetch-malformed inject intercept responses-fetch bad-sse
  run inject-intercept-responses-fetch-draft-429 inject intercept responses-fetch draft-429
  run inject-intercept-responses-fetch-final-403 inject intercept responses-fetch final-403
  run inject-intercept-responses-fetch-bad-args inject intercept responses-fetch bad-args
elif [ "${1:-}" = "poll-teardown" ]; then
  run poll-http-responses-between-requests poll http responses ok between-requests
  run poll-http-scripted-between-requests poll http scripted ok between-requests
else
  for ingress in inject poll; do
    for transport in intercept http; do
      for model in scripted responses; do
        run "$ingress-$transport-$model" "$ingress" "$transport" "$model" ok
      done
    done
  done
  for transport in intercept http; do
    run "inject-$transport-responses-draft-429" inject "$transport" responses draft-429
    run "inject-$transport-responses-final-403" inject "$transport" responses final-403
  done
  run inject-http-responses-malformed inject http responses bad-sse
  run inject-http-responses-bad-args inject http responses bad-args
  run poll-http-responses-between-requests poll http responses ok between-requests
  run poll-http-scripted-between-requests poll http scripted ok between-requests
fi
exit "$scenario_failed"
