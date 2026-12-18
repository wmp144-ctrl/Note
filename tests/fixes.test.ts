import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, pool } from '@/lib/db';
import { attachments, canvasAssets, notes, trashItems } from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import { readJson } from '@/lib/api';
import { getStorage } from '@/lib/storage';
import { sanitizeTiptapDoc } from '@/lib/markdown/server';
import { htmlToMarkdown } from '@/lib/markdown/convert';
import { createFolder, deleteFolder } from '@/lib/services/folders';
import {
  createNote,
  getNote,
  saveNote,
  softDeleteNote,
} from '@/lib/services/notes';
import { createTag } from '@/lib/services/tags';
import { assignProperty, createPropertyDefinition, setPropertyValue } from '@/lib/services/properties';
import { createAttachment, getAttachmentWithContent } from '@/lib/services/attachments';
import { createBase, deleteBase, getBase, listBases, updateBase } from '@/lib/services/bases';
import {
  createCanvas,
  createCanvasAsset,
  deleteCanvas,
  deleteCanvasAsset,
  getCanvas,
  getCanvasAssetWithContent,
  listCanvases,
  updateCanvas,
} from '@/lib/services/canvases';
import { createBackup, restoreBackup } from '@/lib/services/backup';
import { ensureTestWorkspace, getWorkspaceSnapshot, updateSettings } from '@/lib/services/workspace';
import { listTrash } from '@/lib/services/trash';
import { docWithText, saveInput } from './helpers';

afterAll(async () => {
  await pool.end();
});

async function expectAppError(action: Promise<unknown> | (() => unknown), code: string, status?: number) {
  try {
    await (typeof action === 'function' ? action() : action);
    throw new Error(`Expected AppError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    if (status) expect((error as AppError).status).toBe(status);
  }
}

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('security fixes', () => {
  it('rejects non-JSON and cross-origin JSON bodies', async () => {
    const plain = new Request('https://example.com/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'text/plain', host: 'example.com', origin: 'https://example.com' },
      body: '{"title":"x"}',
    });
    await expectAppError(readJson(plain), 'UNSUPPORTED_MEDIA_TYPE', 415);

    const cross = new Request('https://example.com/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'example.com', origin: 'https://evil.example' },
      body: '{"title":"x"}',
    });
    await expectAppError(readJson(cross), 'CROSS_ORIGIN_REQUEST', 403);

    const good = new Request('https://example.com/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', host: 'example.com', origin: 'https://example.com' },
      body: '{"title":"x"}',
    });
    await expect(readJson(good)).resolves.toEqual({ title: 'x' });
  });

  it('sanitises untrusted Tiptap JSON on save', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'امنیت' });
    const malicious = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'لینک بد',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
            {
              type: 'text',
              text: ' لینک خوب',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
          ],
        },
        { type: 'image', attrs: { src: 'javascript:alert(1)' } },
        { type: 'image', attrs: { src: '/api/attachments/00000000-0000-4000-8000-000000000000/content' } },
        { type: 'scriptBlock', attrs: { src: 'evil' } },
      ],
    };
    const saved = await saveNote(ctx, note.id, {
      title: 'امنیت',
      contentJson: malicious,
      contentHtml: '<p onclick="alert(1)">متن <a href="javascript:alert(1)">بد</a></p><script>alert(1)</script>',
      baseVersion: 1,
      saveType: 'manual',
    });
    const jsonText = JSON.stringify(saved.contentJson);
    expect(jsonText).not.toContain('javascript:');
    expect(jsonText).not.toContain('scriptBlock');
    expect(jsonText).toContain('https://example.com');
    expect(jsonText).toContain('/api/attachments/00000000-0000-4000-8000-000000000000/content');
    expect(saved.contentHtml).not.toContain('onclick');
    expect(saved.contentHtml).not.toContain('<script');

    const sanitized = sanitizeTiptapDoc({ type: 'doc', content: [{ type: 'rawHtml', html: '<b>x</b>' }] });
    expect(JSON.stringify(sanitized)).not.toContain('rawHtml');
  });

  it('converts header-less and multi-paragraph tables to valid GFM Markdown', () => {
    const noHeader = htmlToMarkdown('<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></tbody></table>');
    expect(noHeader).toContain('| a | b |');
    expect(noHeader).toContain('| --- | --- |');
    expect(noHeader).toContain('| 1 | 2 |');
    expect(noHeader).not.toContain('<table');

    const multi = htmlToMarkdown(
      '<table><tbody><tr><th><p>a</p></th><th><p>b</p></th></tr><tr><td><p>1</p><p>2</p></td><td><p>3</p><br><p>4</p></td></tr></tbody></table>',
    );
    expect(multi).toContain('| 1 2 | 3 4 |');
    expect(multi.split('\n')).toHaveLength(3);
  });
});

describe('backup restore fixes', () => {
  it('merges duplicate names, remaps files/links/folder scope, restores settings and trash', async () => {
    const source = await ensureTestWorkspace();
    await updateSettings(source, { theme: 'dark', fontSize: 19 });
    const folder = await createFolder(source, { name: 'پوشه هدف' });
    const note = await createNote(source, { folderId: folder.id, title: 'یادداشت پشتیبان' });
    const attachment = await createAttachment(source, note.id, {
      fileName: 'تصویر.png',
      mimeType: 'image/png',
      data: PNG_BYTES,
    });
    const first = await saveNote(source, note.id, {
      ...saveInput(1, { title: 'یادداشت پشتیبان', saveType: 'manual' }),
      contentJson: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'متن' }] },
          { type: 'image', attrs: { src: attachment.url, alt: 'تصویر' } },
        ],
      },
      contentHtml: `<p>متن</p><img src="${attachment.url}" alt="تصویر">`,
    });
    expect(first.version).toBe(2);

    const tag = await createTag(source, { name: 'مهم' });
    const def = await createPropertyDefinition(source, { name: 'وضعیت', type: 'text' });
    await assignProperty(source, note.id, def.id);
    await setPropertyValue(source, note.id, def.id, 'باز');
    // Link the tag through the service used by the UI.
    const { setNoteTags } = await import('@/lib/services/tags');
    await setNoteTags(source, note.id, [tag.id]);

    const base = await createBase(source, { name: 'پایه محدود', config: { folderIds: [folder.id] } });
    expect(base.version).toBe(1);

    const asset = await createCanvasAsset(source, { fileName: 'بوم.png', mimeType: 'image/png', data: PNG_BYTES });
    const canvas = await createCanvas(source, { title: 'بوم پشتیبان' });
    await updateCanvas(source, canvas.id, {
      data: {
        cards: [{ id: 'c1', type: 'image', x: 0, y: 0, width: 200, height: 100, url: asset.url, fileName: 'بوم.png' }],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });

    const trashed = await createNote(source, { folderId: folder.id, title: 'در زباله' });
    await softDeleteNote(source, trashed.id);
    const deletedFolder = await createFolder(source, { name: 'پوشه حذف‌شده' });
    await deleteFolder(source, deletedFolder.id);

    const backup = await createBackup(source);
    expect(backup.trashItems.some((item) => item.name === 'در زباله')).toBe(true);
    expect(backup.folders.some((item) => item.name === 'پوشه حذف‌شده' && item.deletedAt)).toBe(true);
    expect(backup.canvasAssets).toHaveLength(1);

    const target = await ensureTestWorkspace();
    // Same tag/property names already exist in the destination workspace.
    const existingTag = await createTag(target, { name: 'مهم' });
    const existingDef = await createPropertyDefinition(target, { name: 'وضعیت', type: 'text' });

    const result = await restoreBackup(target, { mode: 'merge', backup });
    expect(result.mode).toBe('merge');

    const snapshot = await getWorkspaceSnapshot(target);
    expect(snapshot.settings.theme).toBe('dark');
    expect(snapshot.settings.fontSize).toBe(19);
    expect(snapshot.tags.filter((item) => item.name === 'مهم')).toHaveLength(1);
    expect(snapshot.propertyDefinitions.filter((item) => item.name === 'وضعیت')).toHaveLength(1);

    const restoredFolder = snapshot.folders.find((item) => item.name === 'پوشه هدف');
    expect(restoredFolder).toBeTruthy();
    expect(restoredFolder!.id).not.toBe(folder.id);

    const restoredSummary = snapshot.notes.find((item) => item.title === 'یادداشت پشتیبان');
    expect(restoredSummary).toBeTruthy();
    const restoredNote = await getNote(target, restoredSummary!.id);
    expect(restoredNote.id).not.toBe(note.id);
    expect(restoredNote.attachments).toHaveLength(1);
    expect(restoredNote.attachments[0].id).not.toBe(attachment.id);
    expect(restoredNote.contentHtml).toContain(restoredNote.attachments[0].url);
    expect(restoredNote.contentHtml).not.toContain(attachment.id);
    expect(JSON.stringify(restoredNote.contentJson)).toContain(restoredNote.attachments[0].url);
    const restoredFile = await getAttachmentWithContent(target, restoredNote.attachments[0].id);
    expect(restoredFile.data.equals(PNG_BYTES)).toBe(true);
    expect(restoredNote.tags.map((item) => item.id)).toContain(existingTag.id);
    expect(restoredNote.properties[0].definitionId).toBe(existingDef.id);
    expect(restoredNote.properties[0].value).toBe('باز');

    const targetBase = (await listBases(target)).find((item) => item.name === 'پایه محدود');
    expect(targetBase).toBeTruthy();
    expect(targetBase!.config.folderIds).toEqual([restoredFolder!.id]);

    // Image assets and canvas image URLs are remapped too.
    const targetAssetRows = await db
      .select()
      .from(canvasAssets)
      .where(eq(canvasAssets.workspaceId, target.workspaceId));
    expect(targetAssetRows).toHaveLength(1);
    expect(targetAssetRows[0].id).not.toBe(asset.id);
    const targetCanvases = await listCanvases(target);
    const restoredCanvas = targetCanvases.find((item) => item.title === 'بوم پشتیبان');
    expect(restoredCanvas).toBeTruthy();
    expect(restoredCanvas!.id).not.toBe(canvas.id);
    expect(JSON.stringify(restoredCanvas!.data)).toContain(targetAssetRows[0].id);
    expect(JSON.stringify(restoredCanvas!.data)).not.toContain(`/api/canvas-assets/${asset.id}`);
    const restoredAsset = await getCanvasAssetWithContent(target, targetAssetRows[0].id);
    expect(restoredAsset.data.equals(PNG_BYTES)).toBe(true);

    const trash = await listTrash(target);
    expect(trash.some((item) => item.name === 'در زباله')).toBe(true);
    expect(trash.some((item) => item.name === 'پوشه حذف‌شده')).toBe(true);
  });

  it('replaces content, keeps stable IDs and removes old attachment blobs', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: 'پوشه' });
    const note = await createNote(ctx, { folderId: folder.id, title: 'پایه' });
    const saved = await saveNote(ctx, note.id, saveInput(1, { title: 'پایه', saveType: 'manual' }));
    const kept = await createAttachment(ctx, saved.id, { fileName: 'kept.png', mimeType: 'image/png', data: PNG_BYTES });
    await updateSettings(ctx, { theme: 'dark' });
    const backup = await createBackup(ctx);

    const extraNote = await createNote(ctx, { title: 'اضافه' });
    const extra = await createAttachment(ctx, extraNote.id, {
      fileName: 'extra.png',
      mimeType: 'image/png',
      data: PNG_BYTES,
    });
    const [extraRow] = await db.select().from(attachments).where(eq(attachments.id, extra.id));
    expect(extraRow).toBeTruthy();

    const result = await restoreBackup(ctx, { mode: 'replace', backup });
    expect(result.mode).toBe('replace');
    const snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.notes.some((item) => item.title === 'اضافه')).toBe(false);
    expect(snapshot.notes.some((item) => item.id === note.id)).toBe(true);
    expect(snapshot.settings.theme).toBe('dark');
    const restored = await getNote(ctx, saved.id);
    expect(restored.attachments.map((item) => item.id)).toContain(kept.id);
    expect(restored.attachments.some((item) => item.id === extra.id)).toBe(false);
    // Old blob is deleted after a successful replace.
    await expect(getStorage().get(extraRow.storageKey)).rejects.toBeTruthy();
  });
});

describe('optimistic concurrency and canvas asset cleanup', () => {
  it('rejects stale Base and Canvas saves and increments versions', async () => {
    const ctx = await ensureTestWorkspace();
    const base = await createBase(ctx, { name: 'پایه' });
    const updated = await updateBase(ctx, base.id, { name: 'پایه ۲', baseVersion: 1 });
    expect(updated.version).toBe(2);
    await expectAppError(updateBase(ctx, base.id, { name: 'قدیمی', baseVersion: 1 }), 'VERSION_CONFLICT', 409);
    expect((await getBase(ctx, base.id)).name).toBe('پایه ۲');
    await deleteBase(ctx, base.id);

    const canvas = await createCanvas(ctx, { title: 'بوم' });
    const next = await updateCanvas(ctx, canvas.id, { title: 'بوم ۲', baseVersion: 1 });
    expect(next.version).toBe(2);
    await expectAppError(updateCanvas(ctx, canvas.id, { title: 'قدیمی', baseVersion: 1 }), 'VERSION_CONFLICT', 409);
    expect((await getCanvas(ctx, canvas.id)).title).toBe('بوم ۲');
  });

  it('deletes unused canvas assets, blocks in-use assets and cleans assets with their canvas', async () => {
    const ctx = await ensureTestWorkspace();
    const asset = await createCanvasAsset(ctx, { fileName: 'used.png', mimeType: 'image/png', data: PNG_BYTES });
    const unused = await createCanvasAsset(ctx, { fileName: 'unused.png', mimeType: 'image/png', data: PNG_BYTES });
    const canvas = await createCanvas(ctx, { title: 'بوم' });
    await updateCanvas(ctx, canvas.id, {
      data: {
        cards: [{ id: 'c1', type: 'image', x: 0, y: 0, width: 200, height: 100, url: asset.url, fileName: 'used.png' }],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });

    await expectAppError(deleteCanvasAsset(ctx, asset.id), 'ASSET_IN_USE', 409);
    await deleteCanvasAsset(ctx, unused.id);
    await expectAppError(getCanvasAssetWithContent(ctx, unused.id), 'ATTACHMENT_NOT_FOUND', 404);

    await deleteCanvas(ctx, canvas.id);
    await expectAppError(getCanvasAssetWithContent(ctx, asset.id), 'ATTACHMENT_NOT_FOUND', 404);
  });

  it('filters stale trash entries without writing during listTrash', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'زباله کهنه' });
    await softDeleteNote(ctx, note.id);
    // Simulate a note permanently removed elsewhere; the trash row remains.
    await db.delete(attachments).where(eq(attachments.noteId, note.id));
    await db.delete(notes).where(eq(notes.id, note.id));
    const before = await db.select().from(trashItems).where(eq(trashItems.workspaceId, ctx.workspaceId));
    const items = await listTrash(ctx);
    expect(items.some((item) => item.itemId === note.id)).toBe(false);
    const after = await db.select().from(trashItems).where(eq(trashItems.workspaceId, ctx.workspaceId));
    expect(after.length).toBe(before.length);
  });
});
