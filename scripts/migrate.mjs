#!/usr/bin/env node
/**
 * Applies SQL migrations from ./drizzle in filename order.
 * Tracks applied migrations in the __app_migrations table.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

if (!process.env.DATABASE_URL) {
  // Load .env.local when present (Next.js convention).
  const localEnv = path.resolve('.env.local');
  if (fs.existsSync(localEnv)) {
    const lines = fs.readFileSync(localEnv, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const migrationsDir = path.resolve('drizzle');
const files = fs.existsSync(migrationsDir)
  ? fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort()
  : [];

const client = new Client({ connectionString });
await client.connect();

try {
  await client.query(`
    CREATE TABLE IF NOT EXISTS __app_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const applied = new Set(
    (await client.query('SELECT name FROM __app_migrations')).rows.map((row) => row.name),
  );

  if (files.length === 0) {
    console.log('[migrate] No migration files found in ./drizzle');
  }

  for (const file of files) {
    if (applied.has(file)) {
      console.log(`[migrate] already applied: ${file}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    console.log(`[migrate] applying: ${file}`);
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO __app_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  console.log('[migrate] done');
} finally {
  await client.end();
}
