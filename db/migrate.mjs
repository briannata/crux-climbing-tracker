// Applies .sql files to the database in the order given.
//
//   node db/migrate.mjs db/001_core.sql db/002_rls.sql
//
// Reads DATABASE_URL from .env. Never prints the connection string: a failure
// shows the host only, so a copied-out error can't leak the password.

import { readFileSync, existsSync } from 'node:fs';
import pg from 'pg';

function loadEnv(path = '.env') {
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Add it to .env (never with an EXPO_PUBLIC_ prefix).');
  process.exit(1);
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node db/migrate.mjs <file.sql> [more.sql ...]');
  process.exit(1);
}

const host = (() => {
  try { return new URL(url).host; } catch { return 'unknown host'; }
})();

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  await client.connect();
  console.log(`connected to ${host}`);

  for (const file of files) {
    const sql = readFileSync(file, 'utf8');
    process.stdout.write(`applying ${file} ... `);
    // Each file is one transaction: a half-applied schema is worse than none.
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('commit');
      console.log('ok');
    } catch (err) {
      await client.query('rollback');
      console.log('FAILED (rolled back)');
      console.error(`  ${err.message}`);
      if (err.hint) console.error(`  hint: ${err.hint}`);
      process.exitCode = 1;
      break;
    }
  }
} catch (err) {
  console.error(`could not connect to ${host}: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
