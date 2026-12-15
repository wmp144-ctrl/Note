import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';

const envLocal = path.resolve('.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
dotenv.config();

async function main() {
  const { ensureDefaultWorkspace, getDefaultContext, getWorkspaceSnapshot } = await import(
    '../src/lib/services/workspace'
  );
  const { pool } = await import('../src/lib/db/client');
  try {
    await ensureDefaultWorkspace();
    const ctx = await getDefaultContext();
    const snapshot = await getWorkspaceSnapshot(ctx);
    console.log(
      `[seed] ready: workspace "${snapshot.workspace.name}", user ${snapshot.user.email}, folders ${snapshot.folders.length}, notes ${snapshot.notes.length}`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[seed] failed:', error);
  process.exit(1);
});
