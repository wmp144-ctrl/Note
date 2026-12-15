import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local and configure the database.');
}

const globalForDb = globalThis as unknown as {
  __negarPool?: Pool;
};

export const pool =
  globalForDb.__negarPool ??
  new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
  });

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__negarPool = pool;
}

export const db = drizzle(pool, { schema });
