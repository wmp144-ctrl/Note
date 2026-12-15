#!/usr/bin/env node
/**
 * Starts a real, local PostgreSQL server in user space for development.
 * Data is persisted under data/pg. Keep this process running in its own terminal.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.EMBEDDED_PG_PORT || 54329);
const dir = path.resolve(process.env.EMBEDDED_PG_DIR || './data/pg');
const database = process.env.EMBEDDED_PG_DB || 'negar';
const user = 'postgres';
const password = 'postgres';

function portIsOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(800, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

if (await portIsOpen()) {
  console.log(`[db] PostgreSQL is already listening on 127.0.0.1:${port}.`);
  process.exit(0);
}

fs.mkdirSync(dir, { recursive: true });
const alreadyInitialised = fs.existsSync(path.join(dir, 'PG_VERSION'));

// Recover from a previous runner that stopped without cleanly shutting PostgreSQL down.
const pidFile = path.join(dir, 'postmaster.pid');
if (fs.existsSync(pidFile)) {
  const firstLine = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/)[0];
  const pid = Number(firstLine);
  let alive = false;
  if (Number.isInteger(pid) && pid > 0) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const state = stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3);
      alive = state !== 'Z' && state !== 'X';
    } catch {
      alive = false;
    }
  }
  if (!alive) {
    console.log('[db] Removing stale postmaster.pid from a stopped process.');
    fs.rmSync(pidFile, { force: true });
    // A killed postmaster can leave stale socket files behind in /tmp.
    fs.rmSync(`/tmp/.s.PGSQL.${port}`, { force: true });
    fs.rmSync(`/tmp/.s.PGSQL.${port}.lock`, { force: true });
  }
}

const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user,
  password,
  port,
  persistent: true,
  autoRehydrateSymlinks: true,
});

try {
  if (!alreadyInitialised) {
    console.log('[db] Initialising PostgreSQL cluster...');
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase(database);
  } catch (error) {
    const message = String(error?.message || error);
    // createDatabase throws when the database already exists; anything else is a real error.
    if (!message.includes('already exists') && !message.includes('exist')) {
      const check = await new Promise((resolve) => {
        const socket = net.connect({ host: '127.0.0.1', port });
        socket.once('connect', () => {
          socket.destroy();
          resolve(true);
        });
        socket.once('error', () => resolve(false));
      });
      if (!check) throw error;
    }
  }
  console.log(`[db] READY postgresql://${user}:${password}@127.0.0.1:${port}/${database}`);
} catch (error) {
  console.error('[db] Failed to start embedded PostgreSQL:', error);
  process.exit(1);
}

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[db] ${signal} received, stopping PostgreSQL...`);
  try {
    await pg.stop();
  } catch {
    // ignore shutdown errors
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Keep the Node process alive so the database stays up.
setInterval(() => {}, 1 << 30);
