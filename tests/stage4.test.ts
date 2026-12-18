import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '@/lib/db';
import { ensureTestWorkspace, getWorkspaceSnapshot, updateSettings } from '@/lib/services/workspace';

afterAll(async () => {
  await pool.end();
});

describe('stage 4 UI preferences', () => {
  it('persists system theme, accent color and compact density', async () => {
    const ctx = await ensureTestWorkspace();
    const updated = await updateSettings(ctx, {
      theme: 'system',
      accentColor: 'indigo',
      density: 'compact',
    });
    expect(updated.theme).toBe('system');
    expect(updated.accentColor).toBe('indigo');
    expect(updated.density).toBe('compact');

    const snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.settings.theme).toBe('system');
    expect(snapshot.settings.accentColor).toBe('indigo');
    expect(snapshot.settings.density).toBe('compact');
  });
});
