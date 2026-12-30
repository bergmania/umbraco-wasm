// A returning visitor: their database is older than the build, so Umbraco migrates it during the start.
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const folder = await mkdtemp(path.join(os.tmpdir(), 'umbraco-wasm-'));
const old = path.join(folder, 'Umbraco.sqlite.db');
await copyFile('seed/data/Umbraco.sqlite.db', old);
const database = new DatabaseSync(old);
// Without its state, the migration plan of the prompt package runs again.
const { changes } = database.prepare("DELETE FROM umbracoKeyValue WHERE [key] = 'Umbraco.Core.Upgrader.State+UmbracoAIPrompt'").run();
database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
database.close();
process.env.OLD_DATABASE = old;

const { api, auth, call, check, expect, finish } = await import('./lib/host.mjs');
await rm(folder, { recursive: true });
expect('the database needs an upgrade', changes === 1);
const found = check('search', await call('GET', `${api}/item/document/search?query=About&skip=0&take=10`, auth));
expect('search works right after the upgrade', JSON.parse(found.body).total > 0, found.body.slice(0, 300));
finish();
