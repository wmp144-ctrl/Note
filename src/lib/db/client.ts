import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { logError } from '@/lib/logger';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local and configure the database.');
}

const globalForDb = globalThis as unknown as {
  __negarPool?: Pool;
};

function createPool(): Pool {
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
  });
  // An idle client can lose its connection (network blip, database restart). Without this
  // listener Node treats the pool 'error' event as unhandled and can crash the server.
  pool.on('error', (error) => {
    logError('db.pool', error);
  });
  return pool;
}

export const pool = globalForDb.__negarPool ?? createPool();

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__negarPool = pool;
}

export const db = drizzle(pool, { schema });
