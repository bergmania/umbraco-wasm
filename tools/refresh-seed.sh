#!/usr/bin/env bash
# Copies the native site's database to the seed, without the traces of the computer and the logins that made it.
set -e
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
sqlite3 src/Site/umbraco/Data/Umbraco.sqlite.db "VACUUM INTO '$work/seed.db'"
sqlite3 "$work/seed.db" "
  DELETE FROM umbracoServer; DELETE FROM umbracoCacheInstruction; DELETE FROM umbracoLastSynced;
  DELETE FROM umbracoUserLogin; DELETE FROM umbracoOpenIddictTokens; DELETE FROM umbracoOpenIddictAuthorizations;
  DELETE FROM umbracoAudit WHERE eventType LIKE 'umbraco/user/sign-in/%';
  VACUUM; PRAGMA journal_mode = WAL;" > /dev/null
# The seed is public. Stop when it holds keys, chats or other private data. Only these AI tables may have rows.
problems=""
for table in $(sqlite3 "$work/seed.db" "SELECT name FROM sqlite_master WHERE type = 'table'
    AND (name LIKE 'umbracoAI%' OR name LIKE '%Login%' OR name LIKE '%Token%' OR name LIKE 'umbracoWebhook%')
    AND name NOT IN ('umbracoAIConnection', 'umbracoAIProfile', 'umbracoAISettings', 'umbracoAIAgent', 'umbracoAIPrompt')"); do
  [ "$(sqlite3 "$work/seed.db" "SELECT count(*) FROM \"$table\"")" = 0 ] || problems="$problems $table"
done
[ "$(sqlite3 "$work/seed.db" "SELECT count(*) FROM umbracoAIConnection WHERE providerId <> 'browser-ai'")" = 0 ] || problems="$problems umbracoAIConnection"
[ -z "$problems" ] || { echo "Not copied. Remove the private data from:$problems"; exit 1; }
cp "$work/seed.db" seed/data/Umbraco.sqlite.db
rm -f seed/data/*-shm seed/data/*-wal
