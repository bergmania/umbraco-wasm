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
cp "$work/seed.db" seed/data/Umbraco.sqlite.db
rm -f seed/data/*-shm seed/data/*-wal
