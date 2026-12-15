import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, pool } from '@/lib/db';
import { notes } from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import {
  createFolder,
  deleteFolder,
  updateFolder,
} from '@/lib/services/folders';
import {
  createNote,
  duplicateNote,
  getNote,
  listNoteVersions,
  restoreNoteVersion,
  saveNote,
  searchNotes,
  setNoteFlags,
  softDeleteNote,
} from '@/lib/services/notes';
import { moveNode } from '@/lib/services/tree';
import {
  emptyTrash,
  listTrash,
  permanentDeleteTrashItem,
  restoreTrashItem,
} from '@/lib/services/trash';
import { createTag, deleteTag, listTags, setNoteTags, updateTag } from '@/lib/services/tags';
import {
  assignProperty,
  createPropertyDefinition,
  deletePropertyDefinition,
  removePropertyFromNote,
  setPropertyValue,
  updatePropertyDefinition,
} from '@/lib/services/properties';
import { ensureDailyNote, listDailyRange } from '@/lib/services/daily';
import { createAttachment, deleteAttachment, getAttachmentWithContent, MAX_ATTACHMENT_BYTES } from '@/lib/services/attachments';
import {
  ensureTestWorkspace,
  getWorkspaceSnapshot,
  updateSettings,
} from '@/lib/services/workspace';
import { docWithText, saveInput } from './helpers';

afterAll(async () => {
  await pool.end();
});

async function expectAppError(promise: Promise<unknown>, code: string, status?: number) {
  try {
    await promise;
    throw new Error(`Expected AppError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    if (status) expect((error as AppError).status).toBe(status);
  }
}

describe('folder tree and drag & drop moves', () => {
  it('creates unlimited nested folders, moves notes and folders, and rejects cycles', async () => {
    const ctx = await ensureTestWorkspace();
    const a = await createFolder(ctx, { name: 'پروژه' });
    const b = await createFolder(ctx, { name: 'آرشیو' });
    const c = await createFolder(ctx, { name: 'زیرگروه', parentId: a.id });
    const d = await createFolder(ctx, { name: 'زیرِ زیرگروه', parentId: c.id });
    const note = await createNote(ctx, { folderId: d.id, title: 'یادداشت پروژه' });

    expect(note.folderId).toBe(d.id);
    let snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.map((f) => f.id)).toEqual(expect.arrayContaining([a.id, b.id, c.id, d.id]));

    // Move folder c (with nested d + note) inside b.
    await moveNode(ctx, { itemType: 'folder', itemId: c.id, mode: 'inside', targetId: b.id });
    snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.find((f) => f.id === c.id)?.parentId).toBe(b.id);
    expect(snapshot.folders.find((f) => f.id === d.id)?.parentId).toBe(c.id);
    expect((await getNote(ctx, note.id)).folderId).toBe(d.id);

    // Cycle is rejected: b cannot go inside d (descendant of b).
    await expectAppError(
      moveNode(ctx, { itemType: 'folder', itemId: b.id, mode: 'inside', targetId: d.id }),
      'CYCLE',
      409,
    );

    // Move note inside folder b, then place it before folder c using before/after.
    await moveNode(ctx, { itemType: 'note', itemId: note.id, mode: 'inside', targetId: b.id });
    await moveNode(ctx, {
      itemType: 'note',
      itemId: note.id,
      mode: 'before',
      targetType: 'folder',
      targetId: c.id,
    });
    snapshot = await getWorkspaceSnapshot(ctx);
    const noteSummary = snapshot.notes.find((n) => n.id === note.id)!;
    const folderC = snapshot.folders.find((f) => f.id === c.id)!;
    expect(noteSummary.folderId).toBe(b.id);
    expect(noteSummary.sortOrder).toBeLessThan(folderC.sortOrder);

    // Move folder c back to root.
    await moveNode(ctx, { itemType: 'folder', itemId: c.id, mode: 'root' });
    snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.find((f) => f.id === c.id)?.parentId).toBeNull();

    // Rename and pin folder.
    const renamed = await updateFolder(ctx, b.id, { name: 'آرشیو ۱۴۰۵', pinned: true });
    expect(renamed.name).toBe('آرشیو ۱۴۰۵');
    expect(renamed.pinned).toBe(true);

    // A note can never be placed at the root.
    await expectAppError(
      moveNode(ctx, { itemType: 'note', itemId: note.id, mode: 'before', targetType: 'folder', targetId: a.id }),
      'NOTE_REQUIRES_FOLDER',
      400,
    );
  });

  it('protects structural folders from deletion', async () => {
    const ctx = await ensureTestWorkspace();
    const snapshot = await getWorkspaceSnapshot(ctx);
    const inbox = snapshot.folders.find((f) => f.systemKey === 'inbox')!;
    await expectAppError(deleteFolder(ctx, inbox.id), 'SYSTEM_FOLDER', 409);
  });
});

describe('notes, autosave versions and optimistic concurrency', () => {
  it('creates, saves rich content, keeps markdown/tables, detects conflicts and restores versions', async () => {
    const ctx = await ensureTestWorkspace();
    const created = await createNote(ctx, { title: 'سند اصلی' });
    expect(created.version).toBe(1);
    expect(created.title).toBe('سند اصلی');

    const saved = await saveNote(ctx, created.id, saveInput(1, { title: 'سند اصلی', saveType: 'manual' }));
    expect(saved.version).toBe(2);
    expect(saved.contentMarkdown).toContain('## عنوان اصلی');
    expect(saved.contentMarkdown).toContain('**پررنگ**');
    expect(saved.contentMarkdown).toMatch(/- +مورد اول/);
    expect(saved.contentMarkdown).toContain('```ts');
    expect(saved.contentMarkdown).toContain('| ستون | مقدار |');
    expect(saved.contentMarkdown).toContain('۱۲۳');
    expect(saved.contentHtml).toContain('<strong>پررنگ</strong>');
    expect(saved.contentJson).toMatchObject({ type: 'doc' });

    // Stale baseVersion must not overwrite newer content.
    await expectAppError(
      saveNote(ctx, created.id, { ...saveInput(1, { title: 'نسخه قدیمی' }), contentHtml: '<p>قدیمی</p>', contentJson: docWithText('قدیمی') as unknown as Record<string, unknown> }),
      'VERSION_CONFLICT',
      409,
    );
    const unchanged = await getNote(ctx, created.id);
    expect(unchanged.title).toBe('سند اصلی');
    expect(unchanged.version).toBe(2);

    // Explicit force overwrites and records an "overwrite" version.
    const forced = await saveNote(ctx, created.id, {
      ...saveInput(1, { title: 'بازنویسی آگاهانه', force: true }),
      contentHtml: '<p>متن بازنویسی‌شده</p>',
      contentJson: docWithText('متن بازنویسی‌شده') as unknown as Record<string, unknown>,
    });
    expect(forced.version).toBe(3);
    expect(forced.title).toBe('بازنویسی آگاهانه');

    const versions = await listNoteVersions(ctx, created.id);
    expect(versions.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(versions[0].changeType).toBe('overwrite');

    // Restore version 2: content returns, version counter still increases.
    const v2 = versions.find((v) => v.version === 2)!;
    const restored = await restoreNoteVersion(ctx, created.id, v2.id);
    expect(restored.version).toBe(4);
    expect(restored.title).toBe('سند اصلی');
    expect(restored.contentHtml).toContain('<strong>پررنگ</strong>');
    expect(restored.contentMarkdown).toContain('## عنوان اصلی');

    // Empty title falls back to a localized default.
    const untitledNote = await saveNote(ctx, created.id, {
      ...saveInput(4, { title: '   ', force: true }),
      contentJson: docWithText('x') as unknown as Record<string, unknown>,
      contentHtml: '<p>x</p>',
    });
    expect(untitledNote.title).toBe('بدون عنوان');

    // Pin/favorite do not touch content version.
    const flags = await setNoteFlags(ctx, created.id, { pinned: true, favorite: true });
    expect(flags).toMatchObject({ pinned: true, favorite: true });
    expect((await getNote(ctx, created.id)).version).toBe(untitledNote.version);
  });

  it('sanitizes dangerous HTML and disallowed URLs', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'امنیت' });
    const saved = await saveNote(ctx, note.id, {
      ...saveInput(1),
      contentJson: docWithText('x') as unknown as Record<string, unknown>,
      contentHtml:
        '<p onclick="alert(1)">متن <script>alert(2)</script><a href="javascript:alert(3)">بد</a><a href="https://example.com">خوب</a></p><img src="x" onerror="alert(4)" />',
    });
    expect(saved.contentHtml).not.toContain('<script');
    expect(saved.contentHtml).not.toContain('onclick');
    expect(saved.contentHtml).not.toContain('javascript:');
    expect(saved.contentHtml).not.toContain('onerror');
    expect(saved.contentHtml).toContain('https://example.com');
    expect(saved.contentMarkdown).toContain('[خوب](https://example.com)');
  });

  it('duplicates a note with content, tags, properties and attachments, and soft-deletes it', async () => {
    const ctx = await ensureTestWorkspace();
    const source = await createNote(ctx, { title: 'اصل' });
    const saved = await saveNote(ctx, source.id, saveInput(1, { title: 'اصل', saveType: 'manual' }));
    const tag = await createTag(ctx, { name: 'مهم' });
    await setNoteTags(ctx, source.id, [tag.id]);
    const def = await createPropertyDefinition(ctx, { name: 'وضعیت', type: 'select', options: ['الف', 'ب'] });
    await assignProperty(ctx, source.id, def.id);
    await setPropertyValue(ctx, source.id, def.id, 'ب');
    const att = await createAttachment(ctx, source.id, { fileName: 'سلام.txt', mimeType: 'text/plain', data: Buffer.from('hello') });

    const copy = await duplicateNote(ctx, source.id);
    expect(copy.id).not.toBe(source.id);
    expect(copy.title).toContain('(کپی)');
    expect(copy.contentJson).toEqual(saved.contentJson);
    expect(copy.tags.map((t) => t.name)).toEqual(['مهم']);
    expect(copy.properties[0].value).toBe('ب');
    expect(copy.attachments).toHaveLength(1);
    expect(copy.attachments[0].id).not.toBe(att.id);
    expect(copy.attachments[0].fileName).toBe('سلام.txt');
    expect(copy.version).toBe(1);

    // Copied attachment content is independent and still downloadable.
    const copyFile = await getAttachmentWithContent(ctx, copy.attachments[0].id);
    expect(copyFile.data.toString()).toBe('hello');

    await softDeleteNote(ctx, source.id);
    await expectAppError(getNote(ctx, source.id), 'NOTE_NOT_FOUND', 404);
    const trash = await listTrash(ctx);
    expect(trash.map((t) => t.itemId)).toContain(source.id);
  });
});

describe('internal links', () => {
  it('stores links by stable id, survives rename/move, and marks deleted targets', async () => {
    const ctx = await ensureTestWorkspace();
    const targetFolder = await createFolder(ctx, { name: 'مقصد' });
    const target = await createNote(ctx, { folderId: targetFolder.id, title: 'یادداشت مقصد' });
    const source = await createNote(ctx, { title: 'یادداشت مبدأ' });

    const saved = await saveNote(
      ctx,
      source.id,
      saveInput(1, { title: 'یادداشت مبدأ', linkNoteId: target.id, linkLabel: 'یادداشت مقصد' }),
    );
    expect(saved.links).toHaveLength(1);
    expect(saved.links[0]).toMatchObject({ noteId: target.id, title: 'یادداشت مقصد', missing: false, deleted: false });
    expect(saved.contentMarkdown).toContain(`[یادداشت مقصد](note://${target.id})`);

    // Rename target: backlink shows new title, link id is unchanged.
    await saveNote(ctx, target.id, { ...saveInput(1, { title: 'عنوان تازه مقصد' }), contentJson: docWithText('مقصد') as unknown as Record<string, unknown>, contentHtml: '<p>مقصد</p>' });
    let sourceView = await getNote(ctx, source.id);
    expect(sourceView.links[0]).toMatchObject({ noteId: target.id, title: 'عنوان تازه مقصد', missing: false });
    const linkNode = JSON.stringify(sourceView.contentJson);
    expect(linkNode).not.toContain('data-note-id'); // JSON stores attrs, not HTML
    expect(linkNode).toContain(target.id);
    expect(linkNode).toContain('عنوان تازه مقصد');
    // HTML and Markdown exports also show the live target title.
    expect(sourceView.contentHtml).toContain('عنوان تازه مقصد');
    expect(sourceView.contentHtml).not.toContain('is-missing');
    expect(sourceView.contentMarkdown).toContain(`[عنوان تازه مقصد](note://${target.id})`);

    // Move target to another folder: link still resolves.
    await moveNode(ctx, { itemType: 'note', itemId: target.id, mode: 'inside', targetId: targetFolder.id });
    await moveNode(ctx, { itemType: 'folder', itemId: targetFolder.id, mode: 'root' });
    sourceView = await getNote(ctx, source.id);
    expect(sourceView.links[0].missing).toBe(false);

    // Delete target: link is visibly marked, then recovers after restore.
    await softDeleteNote(ctx, target.id);
    sourceView = await getNote(ctx, source.id);
    expect(sourceView.links[0].missing).toBe(true);
    expect(sourceView.links[0].deleted).toBe(true);
    expect(JSON.stringify(sourceView.contentJson)).toContain('حذف‌شده');
    expect(sourceView.contentHtml).toContain('is-missing');
    expect(sourceView.contentHtml).toContain('data-missing="true"');
    expect(sourceView.contentMarkdown).toContain('(حذف‌شده)');

    const trash = await listTrash(ctx);
    const trashedTarget = trash.find((t) => t.itemId === target.id)!;
    await restoreTrashItem(ctx, trashedTarget.id);
    sourceView = await getNote(ctx, source.id);
    expect(sourceView.links[0].missing).toBe(false);
    expect(sourceView.contentHtml).not.toContain('is-missing');
    expect(sourceView.contentMarkdown).not.toContain('(حذف‌شده)');

    // Permanently deleting the target keeps the source note intact with a "missing" marker.
    await softDeleteNote(ctx, target.id);
    const trashedAgain = (await listTrash(ctx)).find((t) => t.itemId === target.id)!;
    await permanentDeleteTrashItem(ctx, trashedAgain.id);
    sourceView = await getNote(ctx, source.id);
    expect(sourceView.links[0]).toMatchObject({ noteId: target.id, missing: true, deleted: false });
    expect(sourceView.contentHtml).toContain('is-missing');
    expect(sourceView.contentHtml).toContain('data-missing="true"');
  });
});

describe('trash, restore and permanent deletion', () => {
  it('soft-deletes folders with their batch, preserves separately-trashed children, restores and purges', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: 'پوشه اصلی' });
    const child = await createFolder(ctx, { name: 'پوشه فرزند', parentId: folder.id });
    const noteA = await createNote(ctx, { folderId: folder.id, title: 'یادداشت الف' });
    const noteB = await createNote(ctx, { folderId: child.id, title: 'یادداشت ب' });
    const noteC = await createNote(ctx, { folderId: child.id, title: 'یادداشت ج' });

    await softDeleteNote(ctx, noteC.id);
    await deleteFolder(ctx, folder.id);

    let snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.find((f) => f.id === folder.id)).toBeUndefined();
    expect(snapshot.notes.map((n) => n.id)).not.toContain(noteA.id);
    expect(snapshot.notes.map((n) => n.id)).not.toContain(noteB.id);
    await expectAppError(getNote(ctx, noteA.id), 'NOTE_NOT_FOUND', 404);

    let trash = await listTrash(ctx);
    expect(trash).toHaveLength(2);
    const folderTrash = trash.find((t) => t.itemType === 'folder' && t.itemId === folder.id)!;
    const noteCTrash = trash.find((t) => t.itemType === 'note' && t.itemId === noteC.id)!;
    expect(folderTrash).toBeTruthy();

    // Restoring the folder brings back only the batch; the separately trashed note remains in trash.
    await restoreTrashItem(ctx, folderTrash.id);
    snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.map((f) => f.id)).toEqual(expect.arrayContaining([folder.id, child.id]));
    expect(snapshot.notes.map((n) => n.id)).toEqual(expect.arrayContaining([noteA.id, noteB.id]));
    expect(snapshot.notes.map((n) => n.id)).not.toContain(noteC.id);
    trash = await listTrash(ctx);
    expect(trash.map((t) => t.itemId)).toEqual([noteC.id]);

    // Restore remaining note; then delete the folder again and purge permanently.
    await restoreTrashItem(ctx, noteCTrash.id);
    await deleteFolder(ctx, folder.id);
    // Folder deletion now includes all three notes (none already trashed).
    const trashedFolder = (await listTrash(ctx)).find((t) => t.itemType === 'folder' && t.itemId === folder.id)!;
    await permanentDeleteTrashItem(ctx, trashedFolder.id);
    trash = await listTrash(ctx);
    expect(trash).toHaveLength(0);
    const leftover = await db.select({ id: notes.id }).from(notes).where(eq(notes.folderId, child.id));
    expect(leftover).toHaveLength(0);
  });

  it('empties the trash and leaves the workspace clean', async () => {
    const ctx = await ensureTestWorkspace();
    const n1 = await createNote(ctx, { title: 'یک' });
    const n2 = await createNote(ctx, { title: 'دو' });
    await softDeleteNote(ctx, n1.id);
    await softDeleteNote(ctx, n2.id);
    expect(await listTrash(ctx)).toHaveLength(2);
    const result = await emptyTrash(ctx);
    expect(result.deleted).toBe(2);
    expect(await listTrash(ctx)).toHaveLength(0);
    expect((await getWorkspaceSnapshot(ctx)).notes).toHaveLength(0);
  });

  it('restores a note to inbox when its original folder is still deleted', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: 'موقت' });
    const note = await createNote(ctx, { folderId: folder.id, title: 'داخل پوشه' });
    await softDeleteNote(ctx, note.id);
    await deleteFolder(ctx, folder.id);
    // At this point the folder trash item exists; restore the note first.
    const noteTrash = (await listTrash(ctx)).find((t) => t.itemId === note.id)!;
    await restoreTrashItem(ctx, noteTrash.id);
    const restored = await getNote(ctx, note.id);
    const snapshot = await getWorkspaceSnapshot(ctx);
    const inbox = snapshot.folders.find((f) => f.systemKey === 'inbox')!;
    expect(restored.folderId).toBe(inbox.id);
  });
});

describe('tags, properties and search', () => {
  it('manages tags, assigns multiple tags, renames, filters and deletes', async () => {
    const ctx = await ensureTestWorkspace();
    const n1 = await createNote(ctx, { title: 'راهنمای استقرار' });
    const n2 = await createNote(ctx, { title: 'یادداشت متفرقه' });
    const t1 = await createTag(ctx, { name: 'فنی' });
    const t2 = await createTag(ctx, { name: 'مستند' });
    await expectAppError(createTag(ctx, { name: 'فنی' }), 'TAG_EXISTS', 409);

    await setNoteTags(ctx, n1.id, [t1.id, t2.id]);
    await setNoteTags(ctx, n2.id, [t2.id]);
    expect((await getNote(ctx, n1.id)).tags.map((t) => t.name).sort()).toEqual(['فنی', 'مستند'].sort());

    const renamed = await updateTag(ctx, t1.id, { name: 'مهندسی' });
    expect(renamed.name).toBe('مهندسی');
    const byTag = await searchNotes(ctx, { tagId: t1.id });
    expect(byTag.map((n) => n.id)).toEqual([n1.id]);

    const byText = await searchNotes(ctx, { query: 'استقرار' });
    expect(byText.map((n) => n.id)).toEqual([n1.id]);
    const byTagAndText = await searchNotes(ctx, { query: 'استقرار', tagId: t2.id });
    expect(byTagAndText.map((n) => n.id)).toEqual([n1.id]);

    await deleteTag(ctx, t2.id);
    expect((await listTags(ctx)).map((t) => t.name)).toEqual(['مهندسی']);
    expect((await getNote(ctx, n1.id)).tags.map((t) => t.name)).toEqual(['مهندسی']);
  });

  it('supports all property types with validation, updates and removal', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'مشخصات' });
    const defs = {
      text: await createPropertyDefinition(ctx, { name: 'نویسنده', type: 'text' }),
      number: await createPropertyDefinition(ctx, { name: 'امتیاز', type: 'number' }),
      date: await createPropertyDefinition(ctx, { name: 'سررسید', type: 'date' }),
      checkbox: await createPropertyDefinition(ctx, { name: 'تأیید شده', type: 'checkbox' }),
      select: await createPropertyDefinition(ctx, { name: 'اولویت', type: 'select', options: ['کم', 'زیاد'] }),
      multi: await createPropertyDefinition(ctx, { name: 'برچسب‌ها', type: 'multiselect', options: ['الف', 'ب', 'ج'] }),
      url: await createPropertyDefinition(ctx, { name: 'مرجع', type: 'url' }),
    };
    expect(defs.select.options).toEqual(['کم', 'زیاد']);
    await expectAppError(createPropertyDefinition(ctx, { name: 'اولویت', type: 'text' }), 'PROPERTY_EXISTS', 409);

    for (const def of Object.values(defs)) await assignProperty(ctx, note.id, def.id);
    await setPropertyValue(ctx, note.id, defs.text.id, 'سارا');
    await setPropertyValue(ctx, note.id, defs.number.id, 4.5);
    await setPropertyValue(ctx, note.id, defs.date.id, '2026-12-15');
    await setPropertyValue(ctx, note.id, defs.checkbox.id, true);
    await setPropertyValue(ctx, note.id, defs.select.id, 'زیاد');
    await setPropertyValue(ctx, note.id, defs.multi.id, ['الف', 'ج']);
    await setPropertyValue(ctx, note.id, defs.url.id, 'https://example.com/docs');

    await expectAppError(setPropertyValue(ctx, note.id, defs.number.id, 'چهار'), 'PROPERTY_VALUE_INVALID', 422);
    await expectAppError(setPropertyValue(ctx, note.id, defs.select.id, 'نامعتبر'), 'PROPERTY_VALUE_INVALID', 422);
    await expectAppError(setPropertyValue(ctx, note.id, defs.url.id, 'javascript:alert(1)'), 'PROPERTY_VALUE_INVALID', 422);
    await expectAppError(setPropertyValue(ctx, note.id, defs.date.id, '2026-02-30'), 'PROPERTY_VALUE_INVALID', 422);

    const detail = await getNote(ctx, note.id);
    const valueOf = (name: string) => detail.properties.find((p) => p.name === name)?.value;
    expect(valueOf('نویسنده')).toBe('سارا');
    expect(valueOf('امتیاز')).toBe(4.5);
    expect(valueOf('سررسید')).toBe('2026-12-15');
    expect(valueOf('تأیید شده')).toBe(true);
    expect(valueOf('اولویت')).toBe('زیاد');
    expect(valueOf('برچسب‌ها')).toEqual(['الف', 'ج']);
    expect(valueOf('مرجع')).toBe('https://example.com/docs');

    const updated = await updatePropertyDefinition(ctx, defs.select.id, { name: 'اهمیت', options: ['کم', 'زیاد', 'بحرانی'] });
    expect(updated.name).toBe('اهمیت');
    expect(updated.options).toContain('بحرانی');

    await removePropertyFromNote(ctx, note.id, defs.text.id);
    expect((await getNote(ctx, note.id)).properties.map((p) => p.name)).not.toContain('نویسنده');
    await deletePropertyDefinition(ctx, defs.number.id);
    expect((await getNote(ctx, note.id)).properties.map((p) => p.name)).not.toContain('امتیاز');
  });
});

describe('daily notes', () => {
  it('auto-creates one note per date, lists ranges, and restores/recreates after deletion', async () => {
    const ctx = await ensureTestWorkspace();
    const first = await ensureDailyNote(ctx, '2026-12-15');
    expect(first.created).toBe(true);
    expect(first.note.dailyDate).toBe('2026-12-15');
    expect(first.note.title).toContain('۱۴۰۵');
    expect(first.note.folderId).toBe(
      (await getWorkspaceSnapshot(ctx)).folders.find((f) => f.systemKey === 'daily')?.id,
    );

    const second = await ensureDailyNote(ctx, '2026-12-15');
    expect(second.created).toBe(false);
    expect(second.note.id).toBe(first.note.id);

    await ensureDailyNote(ctx, '2026-12-16');
    const range = await listDailyRange(ctx, '2026-12-01', '2026-12-31');
    expect(range.map((r) => r.date)).toEqual(['2026-12-15', '2026-12-16']);

    // Soft delete -> opening the same date restores the note instead of creating a duplicate.
    await softDeleteNote(ctx, first.note.id);
    expect(await listDailyRange(ctx, '2026-12-01', '2026-12-31')).toHaveLength(1);
    const restored = await ensureDailyNote(ctx, '2026-12-15');
    expect(restored.restored).toBe(true);
    expect(restored.note.id).toBe(first.note.id);

    // Permanent delete -> opening the date creates a fresh note.
    await softDeleteNote(ctx, first.note.id);
    const trash = (await listTrash(ctx)).find((t) => t.itemId === first.note.id)!;
    await permanentDeleteTrashItem(ctx, trash.id);
    const recreated = await ensureDailyNote(ctx, '2026-12-15');
    expect(recreated.created).toBe(true);
    expect(recreated.note.id).not.toBe(first.note.id);
  });
});

describe('attachments', () => {
  it('stores, reads, validates and deletes attachments through the storage adapter', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'پیوست‌ها' });
    const att = await createAttachment(ctx, note.id, {
      fileName: 'گزارش نهایی.txt',
      mimeType: 'text/plain',
      data: Buffer.from('محتوای فایل آزمایشی', 'utf8'),
    });
    expect(att.url).toBe(`/api/attachments/${att.id}/content`);
    expect(att.kind).toBe('file');
    expect(att.fileName).toBe('گزارش نهایی.txt');
    expect((await getNote(ctx, note.id)).attachments.map((a) => a.id)).toEqual([att.id]);

    const file = await getAttachmentWithContent(ctx, att.id);
    expect(file.data.toString('utf8')).toBe('محتوای فایل آزمایشی');

    await expectAppError(
      createAttachment(ctx, note.id, { fileName: 'خالی.txt', data: Buffer.alloc(0) }),
      'FILE_EMPTY',
      422,
    );
    await expectAppError(
      createAttachment(ctx, note.id, { fileName: 'بزرگ.bin', data: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1) }),
      'FILE_TOO_LARGE',
      413,
    );

    const image = await createAttachment(ctx, note.id, {
      fileName: 'تصویر.png',
      mimeType: 'image/png',
      data: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    });
    expect(image.kind).toBe('image');

    await deleteAttachment(ctx, att.id);
    await expectAppError(getAttachmentWithContent(ctx, att.id), 'ATTACHMENT_NOT_FOUND', 404);
  });
});

describe('settings', () => {
  it('persists locale and calendar per user and returns them in the bootstrap snapshot', async () => {
    const ctx = await ensureTestWorkspace();
    const updated = await updateSettings(ctx, { locale: 'en', calendar: 'gregorian' });
    expect(updated).toMatchObject({ locale: 'en', calendar: 'gregorian' });
    const snapshot = await getWorkspaceSnapshot({ ...ctx, locale: 'en', calendar: 'gregorian' });
    expect(snapshot.settings).toMatchObject({ locale: 'en', calendar: 'gregorian' });
  });
});
