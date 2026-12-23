#!/usr/bin/env bash
set -euo pipefail

bun build src/index.ts --compile \
  --bytecode --trim --minify --sourcemap=none \
  --define process.env.NODE_ENV='"production"' \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  "$@"
