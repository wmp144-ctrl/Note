import { afterAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { pool } from '@/lib/db';
import { htmlToMarkdown } from '@/lib/markdown/convert';
import { normalizeNoteContent, sanitizeTiptapDoc } from '@/lib/markdown/server';
import { createFolder } from '@/lib/services/folders';
import { createNote, getNote, listBacklinks, saveNote, searchNotes, setNoteFlags } from '@/lib/services/notes';
import { createTag } from '@/lib/services/tags';
import { createBase } from '@/lib/services/bases';
import { createCanvas, getCanvas, updateCanvas } from '@/lib/services/canvases';
import { createTemplate, updateTemplate } from '@/lib/services/templates';
import { listSavedSearches, saveSearch, deleteSavedSearch } from '@/lib/services/saved-searches';
import { runBulkAction } from '@/lib/services/bulk';
import { listDueReminders } from '@/lib/services/reminders';
import { exportNote, exportNotesZip, exportWorkspaceZip } from '@/lib/services/export';
import { importMarkdownBatch } from '@/lib/services/backup';
import { ensureDailyNote } from '@/lib/services/daily';
import { ensureTestWorkspace, getWorkspaceSnapshot } from '@/lib/services/workspace';
import { docWithText } from './helpers';

afterAll(async () => {
  await pool.end();
});

const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

describe('stage 3 features', () => {
  it('lists backlinks for internal links', async () => {
    const ctx = await ensureTestWorkspace();
    const target = await createNote(ctx, { title: unique('هدف') });
    const source = await createNote(ctx, { title: unique('منبع') });
    const contentJson = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'به ' },
            { type: 'internalLink', attrs: { noteId: target.id, label: 'هدف', missing: false } },
          ],
        },
      ],
    };
    await saveNote(ctx, source.id, {
      title: source.title,
      contentJson,
      contentHtml: `<p>به <a href="note://${target.id}" data-note-id="${target.id}">هدف</a></p>`,
      baseVersion: 1,
      saveType: 'manual',
    });
    const backlinks = await listBacklinks(ctx, target.id);
    expect(backlinks.some((item) => item.noteId === source.id)).toBe(true);
  });

  it('filters advanced search and saves searches', async () => {
    const ctx = await ensureTestWorkspace();
    const token = unique('جستجو');
    const note = await createNote(ctx, { title: token });
    await setNoteFlags(ctx, note.id, { favorite: true });
    const results = await searchNotes(ctx, { query: token, favorite: true, sort: 'updatedDesc' });
    expect(results.some((row) => row.id === note.id)).toBe(true);

    const saved = await saveSearch(ctx, {
      name: token,
      params: { q: token, folderId: null, includeSubfolders: true, tagId: null, favorite: true, hasAttachment: false, sort: 'updatedDesc', limit: 60 },
    });
    const list = await listSavedSearches(ctx);
    expect(list.some((item) => item.id === saved.id)).toBe(true);
    await deleteSavedSearch(ctx, saved.id);
    expect((await listSavedSearches(ctx)).some((item) => item.id === saved.id)).toBe(false);
  });

  it('creates notes from templates and applies the daily default', async () => {
    const ctx = await ensureTestWorkspace();
    const template = await createTemplate(ctx, {
      name: unique('قالب'),
      contentJson: docWithText('TEMPLATE_BODY_TOKEN') as unknown as Record<string, unknown>,
      contentHtml: '<p>TEMPLATE_BODY_TOKEN</p>',
    });
    const note = await createNote(ctx, { title: unique('از قالب'), templateId: template.id });
    expect(JSON.stringify(note.contentJson)).toContain('TEMPLATE_BODY_TOKEN');

    await updateTemplate(ctx, template.id, { isDailyDefault: true });
    const daily = await ensureDailyNote(ctx, '2099-05-06');
    expect(JSON.stringify(daily.note.contentJson)).toContain('TEMPLATE_BODY_TOKEN');
    await updateTemplate(ctx, template.id, { isDailyDefault: false });
  });

  it('runs bulk actions on notes', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: unique('پوشه گروهی') });
    const tag = await createTag(ctx, { name: unique('برچسب گروهی') });
    const a = await createNote(ctx, { title: unique('الف') });
    const b = await createNote(ctx, { title: unique('ب') });
    const moved = await runBulkAction(ctx, [a.id, b.id], { type: 'move', folderId: folder.id });
    expect(moved.affected).toBe(2);
    expect((await getNote(ctx, a.id)).folderId).toBe(folder.id);

    await runBulkAction(ctx, [a.id, b.id], { type: 'addTags', tagIds: [tag.id] });
    expect((await getNote(ctx, a.id)).tags.some((item) => item.id === tag.id)).toBe(true);
    await runBulkAction(ctx, [a.id, b.id], { type: 'removeTags', tagIds: [tag.id] });
    expect((await getNote(ctx, a.id)).tags.some((item) => item.id === tag.id)).toBe(false);

    await runBulkAction(ctx, [a.id, b.id], { type: 'favorite', value: true });
    expect((await getNote(ctx, a.id)).favorite).toBe(true);
  });

  it('tracks note metadata and due reminders', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: unique('یادآور') });
    const flags = await setNoteFlags(ctx, note.id, {
      icon: '📌',
      coverUrl: '/api/attachments/x/content',
      remindAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(flags.icon).toBe('📌');
    expect(flags.coverUrl).toBe('/api/attachments/x/content');
    expect(flags.remindAt).toBeTruthy();
    const due = await listDueReminders(ctx);
    expect(due.some((item) => item.noteId === note.id)).toBe(true);
    const cleared = await setNoteFlags(ctx, note.id, { remindAt: null, icon: null, coverUrl: null });
    expect(cleared.remindAt).toBeNull();
  });

  it('exports HTML, workspace ZIP and selected notes ZIP', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: unique('خروجی') });
    const html = await exportNote(ctx, note.id, 'html');
    expect(html.buffer.toString('utf8').toLowerCase()).toContain('<!doctype html>');
    expect(html.fileName.endsWith('.html')).toBe(true);

    const workspace = await JSZip.loadAsync(await exportWorkspaceZip(ctx));
    expect(Object.keys(workspace.files).some((name) => name.endsWith('.md'))).toBe(true);

    const selected = await JSZip.loadAsync(await exportNotesZip(ctx, [note.id], 'html'));
    expect(Object.keys(selected.files).some((name) => name.endsWith('.html'))).toBe(true);
  });

  it('imports markdown batch with folders', async () => {
    const ctx = await ensureTestWorkspace();
    const root = unique('وارداتی');
    const result = await importMarkdownBatch(
      ctx,
      [
        {
          path: `${root}/زیرپوشه/یادداشت.md`,
          title: 'یادداشت',
          contentJson: docWithText('BATCH_BODY') as unknown as Record<string, unknown>,
          contentHtml: '<p>BATCH_BODY</p>',
        },
      ],
      true,
    );
    expect(result.imported).toBe(1);
    const snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.folders.some((folder) => folder.name === root)).toBe(true);
    expect(snapshot.folders.some((folder) => folder.name === 'زیرپوشه')).toBe(true);
  });

  it('supports details and footnotes in sanitizer and markdown conversion', () => {
    const doc = sanitizeTiptapDoc({
      type: 'doc',
      content: [
        { type: 'details', attrs: { summary: 'خلاصه' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'داخل' }] }] },
        { type: 'paragraph', content: [{ type: 'footnoteRef', attrs: { id: 'f1', text: 'پانویس' } }] },
        { type: 'scriptBlock', attrs: { src: 'x' } },
      ],
    });
    const json = JSON.stringify(doc);
    expect(json).toContain('details');
    expect(json).toContain('footnoteRef');
    expect(json).not.toContain('scriptBlock');

    const normalized = normalizeNoteContent(
      '<p onclick="alert(1)">سلام<sup data-footnote="توضیح"></sup></p><details open><summary>بیشتر</summary><p>متن</p></details>',
    );
    expect(normalized.contentHtml).toContain('data-footnote');
    expect(normalized.contentHtml).toContain('<details');
    expect(normalized.contentHtml).not.toContain('onclick');

    const md = htmlToMarkdown('<details><summary>بیشتر</summary><p>متن</p></details><p>x<sup data-footnote="توضیح"></sup></p>');
    expect(md).toContain('<details>');
    expect(md).toContain('data-footnote');
  });

  it('persists base grouping/summary config and canvas groups', async () => {
    const ctx = await ensureTestWorkspace();
    const base = await createBase(ctx, {
      name: unique('پایه گروه'),
      config: { view: 'board', groupBy: 'folder', summaries: { title: 'count' } },
    });
    expect(base.config.view).toBe('board');
    expect(base.config.groupBy).toBe('folder');
    expect(base.config.summaries.title).toBe('count');

    const canvas = await createCanvas(ctx, { title: unique('بوم گروه') });
    const updated = await updateCanvas(ctx, canvas.id, {
      baseVersion: 1,
      data: {
        cards: [{ id: 'c1', type: 'text', x: 10, y: 20, width: 220, height: 120, text: 'سلام' }],
        edges: [],
        groups: [{ id: 'g1', title: 'گروه', x: 0, y: 0, width: 400, height: 300 }],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
    expect(updated.data.groups?.[0]?.title).toBe('گروه');
    const reloaded = await getCanvas(ctx, canvas.id);
    expect(reloaded.data.groups?.[0]?.id).toBe('g1');
  });
});
