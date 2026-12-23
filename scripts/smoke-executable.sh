#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(mktemp -d /tmp/parmelae-smoke.XXXXXXXX)"
trap 'rm -rf "$scratch"' EXIT
cd "$root"

executable="$root/dist/parmelae-bot"
if [[ ${1:-} == --native ]]; then
  executable="$scratch/parmelae-bot"
  bash scripts/build-executable.sh --outfile="$executable"
fi

expected_version="$(cat .bun-version)"
actual_version="$(BUN_BE_BUN=1 "$executable" --version)"
printf 'Compiled Bun runtime: %s\n' "$actual_version"
if [[ "$actual_version" != "$expected_version" ]]; then
  echo "Select Bun $expected_version on PATH and rerun the build and smoke test." >&2
  exit 1
fi

cd "$scratch"

migrations="$root/prisma/migrations"
db="$scratch/test.db"
bot() {
  env -i PATH="$PATH" DATABASE_URL="file:$db" BACKUP_DIR="$scratch/backups" \
    PRISMA_MIGRATIONS_DIR="$migrations" USERNAME=smoke_bot TELEGRAM_TOKEN=123:fake \
    OPENAI_API_KEY=fake HELICONE_API_KEY=fake SERPAPI_API_KEY=fake CHAT_ALLOWLIST=42 \
    "$executable" "$@"
}

bot deploy migrate
for file in "$migrations"/*/migration.sql; do
  basename "$(dirname "$file")"
done | LC_ALL=C sort > expected
sqlite3 -readonly "$db" 'SELECT migration_name FROM _prisma_migrations
  WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name' > applied
diff -u expected applied

sqlite3 "$db" "INSERT INTO Chat (id, type) VALUES (42, 'private')"
sqlite3 -readonly "$db" '.dump _prisma_migrations' > before
bot deploy migrate
sqlite3 -readonly "$db" '.dump _prisma_migrations' > after
diff -u before after

bot deploy backup
backup=(backups/sqlite-backup-*.db)
test "${#backup[@]}" -eq 1
test "$(sqlite3 -readonly "${backup[0]}" 'PRAGMA integrity_check')" = ok
test "$(sqlite3 -readonly "${backup[0]}" 'SELECT type FROM Chat WHERE id = 42')" = private

bot --check-startup | grep -Fx 'Startup check passed.'
