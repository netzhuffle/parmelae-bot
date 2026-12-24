#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.bun/bin:$PATH"
cd "$(dirname "$0")"
test "$(uname -s)" = Linux
if test -r /etc/os-release; then
  sed -n '/^PRETTY_NAME=/p' /etc/os-release
fi
uname -rm
bun --version
if command -v uptime >/dev/null; then uptime; else cat /proc/loadavg; fi
getconf _NPROCESSORS_ONLN
exec bun --no-env-file probe.ts linux
