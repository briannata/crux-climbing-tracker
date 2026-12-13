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
  // Enabling the Data API set default privileges so EVERY future table owned
  // by neondb_owner is granted to `authenticated` automatically. A table
  // created without RLS is therefore readable and writable by anyone who
  // signs up, immediately and silently. This audit makes that impossible to
  // ship by accident.
  const audit = await client.query(`
    select c.relname,
           c.relrowsecurity as rls,
           (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
    order by c.relname
  `);

  const exposed = audit.rows.filter(r => !r.rls || r.policies === 0);
  if (exposed.length > 0) {
    console.error('\nEXPOSED TABLES — every signed-up user can reach these:');
    for (const r of exposed) {
      console.error(`  ${r.relname}: rls=${r.rls ? 'on' : 'OFF'} policies=${r.policies}`);
    }
    console.error('Add RLS and policies in the same migration that creates a table.');
    process.exitCode = 1;
  } else {
    console.log(`rls audit: ${audit.rows.length} tables, all with RLS and at least one policy`);
  }
} catch (err) {
  console.error(`could not connect to ${host}: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
