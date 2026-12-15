import { afterAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import * as mupdf from 'mupdf';
import { PDFDocument } from 'pdf-lib';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@/lib/db';
import { folders, notes } from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import {
  createFolder,
} from '@/lib/services/folders';
import {
  createNote,
  getNote,
  getNoteVersion,
  listNoteVersions,
  restoreNoteVersion,
  saveNote,
  searchNotes,
  updateNoteTitle,
} from '@/lib/services/notes';
import {
  assignProperty,
  createPropertyDefinition,
  setPropertyValue,
} from '@/lib/services/properties';
import { createTag, setNoteTags } from '@/lib/services/tags';
import { createBase, deleteBase, getBaseWithRows, listBases, queryBaseRows, updateBase } from '@/lib/services/bases';
import {
  createAttachment,
  deleteAttachment,
  getAttachmentWithContent,
  validateAttachmentFile,
} from '@/lib/services/attachments';
import { exportNote } from '@/lib/services/export';
import {
  createCanvas,
  createCanvasAsset,
  deleteCanvas,
  getCanvas,
  getCanvasAssetWithContent,
  listCanvases,
  updateCanvas,
} from '@/lib/services/canvases';
import {
  createBackup,
  exportAllMarkdownZip,
  importMarkdownNote,
  restoreBackup,
  type BackupFile,
} from '@/lib/services/backup';
import { ensureTestWorkspace, getWorkspaceSnapshot, updateSettings } from '@/lib/services/workspace';
import type { NoteDetailDTO, TiptapDoc } from '@/lib/types';
import { saveInput } from './helpers';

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

/** 1x1 transparent PNG. */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function styledTableDoc(): { json: TiptapDoc; html: string } {
  const json: TiptapDoc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'جدول فروش فارسی' }] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableHeader',
                attrs: { colspan: 1, rowspan: 1, backgroundColor: '#dbeafe', textColor: '#1e3a8a', textAlign: 'center' },
                content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'شرح کالا' }] }],
              },
              {
                type: 'tableHeader',
                attrs: { colspan: 1, rowspan: 1, backgroundColor: '#dbeafe', textColor: '#1e3a8a', textAlign: 'center' },
                content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'مبلغ (ریال)' }] }],
              },
            ],
          },
          {
            type: 'tableRow',
            attrs: { height: 64 },
            content: [
              {
                type: 'tableCell',
                attrs: { colspan: 1, rowspan: 2, backgroundColor: '#fef3c7', textColor: '#7c2d12', textAlign: 'start' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'دفتر اداری Persian Office' }] }],
              },
              {
                type: 'tableCell',
                attrs: { colspan: 1, rowspan: 1, backgroundColor: '#f0fdf4', textColor: '#14532d', textAlign: 'end' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '۱۲۵۰۰۰' }] }],
              },
            ],
          },
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                attrs: { colspan: 1, rowspan: 1, backgroundColor: null, textColor: null, textAlign: null },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'English item' }] }],
              },
            ],
          },
        ],
      },
    ],
  };
  const html = [
    '<h2>جدول فروش فارسی</h2>',
    '<table class="tiptap-table"><tbody>',
    '<tr><th colspan="1" rowspan="1" style="background-color: #dbeafe; text-align: center"><p><strong>شرح کالا</strong></p></th><th colspan="1" rowspan="1" style="background-color: #dbeafe; text-align: center"><p><strong>مبلغ (ریال)</strong></p></th></tr>',
    '<tr style="height: 64px"><td colspan="1" rowspan="2" style="background-color: #fef3c7; text-align: start"><p>دفتر اداری Persian Office</p></td><td colspan="1" rowspan="1" style="background-color: #f0fdf4; text-align: end"><p>۱۲۵۰۰۰</p></td></tr>',
    '<tr><td colspan="1" rowspan="1"><p>English item</p></td></tr>',
    '</tbody></table>',
  ].join('');
  // Text colour is stored as an inline style too; the sanitizer must keep it.
  const coloredHtml = html.replace('<p>۱۲۵۰۰۰</p>', '<p><span style="color: #14532d">۱۲۵۰۰۰</span></p>');
  return { json, html: coloredHtml };
}

describe('stage 2: settings persistence', () => {
  it('stores and returns every appearance, editor, language and retention setting', async () => {
    const ctx = await ensureTestWorkspace();
    const saved = await updateSettings(ctx, {
      theme: 'dark',
      fontFamily: 'inter',
      fontSize: 19,
      contentWidth: 900,
      editorModeDefault: 'source',
      textDirection: 'rtl',
      showToolbar: false,
      autosaveEnabled: false,
      autosaveDelay: 1500,
      dateFormat: 'long',
      versionRetentionCount: 12,
      versionRetentionDays: 30,
    });
    expect(saved.theme).toBe('dark');
    expect(saved.fontSize).toBe(19);
    expect(saved.autosaveDelay).toBe(1500);
    expect(saved.versionRetentionCount).toBe(12);
    const snapshot = await getWorkspaceSnapshot(ctx);
    expect(snapshot.settings).toMatchObject({
      theme: 'dark',
      fontFamily: 'inter',
      contentWidth: 900,
      editorModeDefault: 'source',
      textDirection: 'rtl',
      showToolbar: false,
      autosaveEnabled: false,
      dateFormat: 'long',
      versionRetentionDays: 30,
    });
  });
});

describe('stage 2: version history', () => {
  it('records versions, skips duplicates, prunes by retention and restores safely', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'نسخه‌ها' });
    let current: NoteDetailDTO = note;
    current = await saveNote(ctx, note.id, {
      title: 'نسخه‌ها',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نسخه یک' }] }] },
      contentHtml: '<p>نسخه یک</p>',
      baseVersion: current.version,
      saveType: 'manual',
    });
    const afterFirst = current.version;
    current = await saveNote(ctx, note.id, {
      title: 'نسخه‌ها',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نسخه دو' }] }] },
      contentHtml: '<p>نسخه دو</p>',
      baseVersion: current.version,
      saveType: 'manual',
    });
    expect(current.version).toBeGreaterThan(afterFirst);

    // Saving identical content must not create a new version.
    const versionBefore = current.version;
    const same = await saveNote(ctx, note.id, {
      title: 'نسخه‌ها',
      contentJson: current.contentJson,
      contentHtml: current.contentHtml,
      baseVersion: current.version,
      saveType: 'manual',
    });
    expect(same.version).toBe(versionBefore);

    const versions = await listNoteVersions(ctx, note.id);
    expect(versions.length).toBeGreaterThanOrEqual(2);
    // Newest first and no duplicate version numbers.
    expect(new Set(versions.map((v) => v.version)).size).toBe(versions.length);

    // Pick the first manual save ("نسخه یک"), skipping the initial empty "create" snapshot.
    const manualVersions = versions.filter((v) => v.changeType === 'manual');
    expect(manualVersions.length).toBeGreaterThanOrEqual(2);
    const old = manualVersions[manualVersions.length - 1];
    const detail = await getNoteVersion(ctx, note.id, old.id);
    expect(detail.contentHtml).toContain('نسخه یک');
    expect(detail.version).toBe(old.version);

    // The current content is already stored in history before the restore, so it survives.
    const currentSnapshot = versions.find((v) => v.version === current.version);
    expect(currentSnapshot).toBeTruthy();
    const currentDetail = await getNoteVersion(ctx, note.id, currentSnapshot!.id);
    expect(currentDetail.contentHtml).toContain('نسخه دو');

    // Restore: content returns to the old version, the version counter increases, and the
    // pre-restore snapshot ("نسخه دو") remains retrievable in history.
    const restored = await restoreNoteVersion(ctx, note.id, old.id);
    expect(restored.contentHtml).toContain('نسخه یک');
    expect(restored.contentHtml).not.toContain('نسخه دو');
    const versionsAfter = await listNoteVersions(ctx, note.id);
    expect(versionsAfter.some((v) => v.changeType === 'restore')).toBe(true);
    const preserved = versionsAfter.find((v) => v.version === current.version);
    expect(preserved).toBeTruthy();
    expect((await getNoteVersion(ctx, note.id, preserved!.id)).contentHtml).toContain('نسخه دو');

    // Retention: keep at most 1 stored version; the newest one always survives.
    await updateSettings(ctx, { versionRetentionCount: 1 });
    const again = await saveNote(ctx, note.id, {
      title: 'نسخه‌ها',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نسخه سه' }] }] },
      contentHtml: '<p>نسخه سه</p>',
      baseVersion: restored.version,
      saveType: 'manual',
    });
    expect(again.version).toBeGreaterThan(restored.version);
    const pruned = await listNoteVersions(ctx, note.id);
    expect(pruned.length).toBe(1);
    expect(pruned[0].version).toBe(again.version);
  });
});

describe('stage 2: advanced tables', () => {
  it('keeps cell styles, merges, row height and table JSON through save and reload', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'جدول' });
    const { json, html } = styledTableDoc();
    const saved = await saveNote(ctx, note.id, {
      title: 'جدول پیشرفته',
      contentJson: json as unknown as Record<string, unknown>,
      contentHtml: html,
      baseVersion: note.version,
      saveType: 'manual',
    });
    const loaded = await getNote(ctx, note.id);
    // Inline styles survive sanitisation.
    expect(loaded.contentHtml).toContain('background-color:#dbeafe');
    expect(loaded.contentHtml).toContain('background-color:#fef3c7');
    expect(loaded.contentHtml).toContain('text-align:end');
    expect(loaded.contentHtml).toContain('colspan="1"');
    expect(loaded.contentHtml).toContain('rowspan="2"');
    expect(loaded.contentHtml).toContain('color:#14532d');
    expect(loaded.contentHtml).toContain('height:64px');
    // The original table JSON (advanced attributes) is preserved for editing.
    const tableJson = JSON.stringify(loaded.contentJson);
    expect(tableJson).toContain('backgroundColor');
    expect(tableJson).toContain('rowspan');
    expect(loaded.contentJson).toBeTruthy();
    expect(saved.version).toBe(loaded.version);
    // Malicious table styles are stripped while valid ones stay.
    const malicious = await saveNote(ctx, note.id, {
      title: 'جدول پیشرفته',
      contentJson: json as unknown as Record<string, unknown>,
      contentHtml:
        '<table><tbody><tr><td style="background-color: #ff0000; background-image: url(javascript:alert(1)); text-align: center"><p onclick="alert(1)">x</p></td></tr></tbody></table><script>alert(1)</script>',
      baseVersion: loaded.version,
      saveType: 'manual',
    });
    expect(malicious.contentHtml).not.toContain('script');
    expect(malicious.contentHtml).not.toContain('onclick');
    expect(malicious.contentHtml).not.toContain('javascript:');
    expect(malicious.contentHtml).toContain('background-color:#ff0000');
  });
});

describe('stage 2: Bases', () => {
  it('creates, queries with filters/sorts/scope, edits inline data and deletes', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: 'پروژه‌ها' });
    const status = await createPropertyDefinition(ctx, { name: 'وضعیت', type: 'select', options: ['باز', 'بسته'] });
    const priority = await createPropertyDefinition(ctx, { name: 'اولویت', type: 'number' });
    const tag = await createTag(ctx, { name: 'مهم' });

    const n1 = await createNote(ctx, { folderId: folder.id, title: 'یادداشت الف' });
    const n2 = await createNote(ctx, { folderId: folder.id, title: 'یادداشت ب' });
    await assignProperty(ctx, n1.id, status.id);
    await setPropertyValue(ctx, n1.id, status.id, 'باز');
    await assignProperty(ctx, n1.id, priority.id);
    await setPropertyValue(ctx, n1.id, priority.id, 5);
    await setNoteTags(ctx, n1.id, [tag.id]);
    await assignProperty(ctx, n2.id, status.id);
    await setPropertyValue(ctx, n2.id, status.id, 'بسته');

    const base = await createBase(ctx, {
      name: 'پروژه‌های باز',
      description: 'یادداشت‌های باز',
      config: {
        folderIds: [folder.id],
        includeSubfolders: true,
        view: 'table',
        columns: ['title', `prop:${status.id}`, `prop:${priority.id}`, 'tags'],
        filters: [{ key: `prop:${status.id}`, op: 'equals', value: 'باز' }],
        sorts: [{ key: `prop:${priority.id}`, direction: 'desc' }],
      },
    });
    expect(base.name).toBe('پروژه‌های باز');
    const listed = await listBases(ctx);
    expect(listed.map((b) => b.id)).toContain(base.id);

    let result = await getBaseWithRows(ctx, base.id);
    expect(result.rows.map((r) => r.id)).toEqual([n1.id]);
    expect(result.rows[0].properties[priority.id]).toBe(5);

    // Inline edits from the Base UI flow through the same services and show up in the Base.
    await updateNoteTitle(ctx, n1.id, { title: 'یادداشت الف ویرایش‌شده', baseVersion: n1.version });
    await setPropertyValue(ctx, n1.id, status.id, 'بسته');
    result = await getBaseWithRows(ctx, base.id);
    expect(result.rows.length).toBe(0);

    // Switch the view and filter: both notes are closed now.
    await updateBase(ctx, base.id, {
      name: 'همه وضعیت‌ها',
      config: {
        ...result.base.config,
        view: 'cards',
        filters: [{ key: `prop:${status.id}`, op: 'equals', value: 'بسته' }],
        sorts: [{ key: 'title', direction: 'asc' }],
      },
    });
    result = await getBaseWithRows(ctx, base.id);
    expect(result.base.config.view).toBe('cards');
    expect(result.rows.length).toBe(2);

    // Text search filter, empty filter and OR mode.
    const textRows = await queryBaseRows(ctx, {
      folderIds: null,
      includeSubfolders: true,
      filters: [{ key: 'title', op: 'contains', value: 'ویرایش' }],
      sorts: [],
    });
    expect(textRows.map((r) => r.id)).toEqual([n1.id]);
    const orRows = await queryBaseRows(ctx, {
      folderIds: null,
      includeSubfolders: true,
      filterMode: 'or',
      filters: [
        { key: 'title', op: 'equals', value: 'یادداشت ب' },
        { key: `prop:${priority.id}`, op: 'gt', value: '3' },
      ],
      sorts: [{ key: 'title', direction: 'asc' }],
    });
    expect(orRows.map((r) => r.id).sort()).toEqual([n1.id, n2.id].sort());
    const emptyRows = await queryBaseRows(ctx, {
      folderIds: null,
      includeSubfolders: true,
      filters: [{ key: `prop:${priority.id}`, op: 'isEmpty' }],
      sorts: [],
    });
    expect(emptyRows.some((r) => r.id === n2.id)).toBe(true);

    // Folder scope excludes notes outside the folder.
    const otherFolder = await createFolder(ctx, { name: 'جای دیگر' });
    const outside = await createNote(ctx, { folderId: otherFolder.id, title: 'بیرون' });
    const scoped = await queryBaseRows(ctx, {
      folderIds: [folder.id],
      includeSubfolders: false,
      filters: [],
      sorts: [],
    });
    expect(scoped.some((r) => r.id === outside.id)).toBe(false);
    expect(scoped.some((r) => r.id === n1.id)).toBe(true);

    await deleteBase(ctx, base.id);
    await expectAppError(getBaseWithRows(ctx, base.id), 'BASE_NOT_FOUND', 404);
  });
});

describe('stage 2: attachments and Canvas', () => {
  it('enforces file type and size limits and keeps other attachments intact on delete', async () => {
    const ctx = await ensureTestWorkspace();
    expect(validateAttachmentFile({ fileName: 'a.png', mimeType: 'image/png', size: 10 })).toBe('image/png');
    await expectAppError(
      () => validateAttachmentFile({ fileName: 'x.svg', mimeType: 'image/svg+xml', size: 10 }),
      'FILE_TYPE_NOT_ALLOWED',
      415,
    );
    await expectAppError(
      () => validateAttachmentFile({ fileName: 'x.html', mimeType: 'text/html', size: 10 }),
      'FILE_TYPE_NOT_ALLOWED',
      415,
    );
    await expectAppError(
      () => validateAttachmentFile({ fileName: 'x.js', mimeType: 'application/javascript', size: 10 }),
      'FILE_TYPE_NOT_ALLOWED',
      415,
    );
    await expectAppError(
      () => validateAttachmentFile({ fileName: 'big.png', mimeType: 'image/png', size: 50 * 1024 * 1024 }),
      'FILE_TOO_LARGE',
      413,
    );

    const noteA = await createNote(ctx, { title: 'پیوست الف' });
    const noteB = await createNote(ctx, { title: 'پیوست ب' });
    const attA = await createAttachment(ctx, noteA.id, { fileName: 'تصویر.png', mimeType: 'image/png', data: PNG_BYTES });
    const attB = await createAttachment(ctx, noteB.id, { fileName: 'سند.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4\n%%EOF') });
    expect(attA.kind).toBe('image');
    expect(attB.kind).toBe('file');
    const stored = await getAttachmentWithContent(ctx, attA.id);
    expect(stored.data.equals(PNG_BYTES)).toBe(true);
    expect(stored.row.fileName).toBe('تصویر.png');

    await deleteAttachment(ctx, attA.id);
    await expectAppError(getAttachmentWithContent(ctx, attA.id), 'ATTACHMENT_NOT_FOUND', 404);
    // Deleting one note's attachment does not touch another note's attachment or the note itself.
    const stillThere = await getAttachmentWithContent(ctx, attB.id);
    expect(stillThere.data.length).toBeGreaterThan(0);
    const noteBLoaded = await getNote(ctx, noteB.id);
    expect(noteBLoaded.attachments.map((a) => a.id)).toContain(attB.id);
  });

  it('creates canvases, persists cards/edges/viewport and stores image assets', async () => {
    const ctx = await ensureTestWorkspace();
    const canvas = await createCanvas(ctx, { title: 'بوم آزمایشی' });
    const data = {
      cards: [
        { id: 'c-1', type: 'note' as const, x: 10, y: 20, width: 260, height: 120, noteId: crypto.randomUUID() },
        { id: 'c-2', type: 'text' as const, x: 400, y: 80, width: 240, height: 130, text: 'متن کارت' },
      ],
      edges: [{ id: 'e-1', from: 'c-1', to: 'c-2' }],
      viewport: { x: -40, y: 12, zoom: 1.25 },
    };
    const updated = await updateCanvas(ctx, canvas.id, { title: 'بوم ویرایش‌شده', data });
    expect(updated.title).toBe('بوم ویرایش‌شده');
    const loaded = await getCanvas(ctx, canvas.id);
    expect(loaded.data.cards).toHaveLength(2);
    expect(loaded.data.cards[1].text).toBe('متن کارت');
    expect(loaded.data.edges[0]).toMatchObject({ from: 'c-1', to: 'c-2' });
    expect(loaded.data.viewport).toEqual({ x: -40, y: 12, zoom: 1.25 });
    expect((await listCanvases(ctx)).map((c) => c.id)).toContain(canvas.id);

    const asset = await createCanvasAsset(ctx, { fileName: 'نمودار.png', mimeType: 'image/png', data: PNG_BYTES });
    expect(asset.url).toContain('/api/canvas-assets/');
    const assetContent = await getCanvasAssetWithContent(ctx, asset.id);
    expect(assetContent.data.equals(PNG_BYTES)).toBe(true);
    await expectAppError(
      createCanvasAsset(ctx, { fileName: 'x.svg', mimeType: 'image/svg+xml', data: PNG_BYTES }),
      'FILE_TYPE_NOT_ALLOWED',
      415,
    );

    await deleteCanvas(ctx, canvas.id);
    await expectAppError(getCanvas(ctx, canvas.id), 'CANVAS_NOT_FOUND', 404);
  });
});

describe('stage 2: Word and PDF export', () => {
  it('exports DOCX with RTL, tables, images, links and Persian text', async () => {
    const ctx = await ensureTestWorkspace();
    const target = await createNote(ctx, { title: 'یادداشت هدف' });
    const note = await createNote(ctx, { title: 'گزارش فروش' });
    const attachment = await createAttachment(ctx, note.id, { fileName: 'logo.png', mimeType: 'image/png', data: PNG_BYTES });
    const { json, html } = styledTableDoc();
    const withExtras: TiptapDoc = {
      type: 'doc',
      content: [
        ...(json.content ?? []),
        { type: 'paragraph', content: [{ type: 'text', text: 'Mixed متن فارسی and English ۱۲۳۴۵' }] },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'مورد اول' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'مورد دوم' }] }] },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'پیوند ' },
            { type: 'text', marks: [{ type: 'link', attrs: { href: 'https://example.com/doc' } }], text: 'https://example.com/doc' },
            { type: 'text', text: ' و ' },
            { type: 'internalLink', attrs: { noteId: target.id, label: 'یادداشت هدف' } },
          ],
        },
        { type: 'image', attrs: { src: attachment.url, alt: 'logo' } },
      ],
    };
    const fullHtml = `${html}<p>Mixed متن فارسی and English ۱۲۳۴۵</p><ul><li><p>مورد اول</p></li><li><p>مورد دوم</p></li></ul><p>پیوند <a href="https://example.com/doc">https://example.com/doc</a></p><p><img src="${attachment.url}" alt="logo"></p>`;
    const saved = await saveNote(ctx, note.id, {
      title: 'گزارش فروش',
      contentJson: withExtras as unknown as Record<string, unknown>,
      contentHtml: fullHtml,
      baseVersion: note.version,
      saveType: 'manual',
    });
    expect(saved.version).toBeGreaterThan(0);

    const docx = await exportNote(ctx, note.id, 'docx');
    expect(docx.fileName.endsWith('.docx')).toBe(true);
    expect(docx.contentType).toContain('wordprocessingml');
    const zip = await JSZip.loadAsync(docx.buffer);
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('w:bidi');
    expect(xml).toContain('w:rtl');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('w:vMerge');
    expect(xml).toContain('w:drawing');
    expect(xml).toContain('w:hyperlink');
    expect(xml).toContain('w:shd');
    expect(xml).toContain('w:color');
    expect(xml).toContain('شرح کالا');
    expect(xml).toContain('Mixed متن فارسی and English');
    expect(xml).toContain('۱۲۵۰۰۰');
    const media = Object.keys(zip.files).filter((name) => name.startsWith('word/media/'));
    expect(media.length).toBeGreaterThanOrEqual(1);
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
    expect(rels).toContain('https://example.com/doc');

    const md = await exportNote(ctx, note.id, 'md');
    expect(md.buffer.toString('utf8')).toContain('# گزارش فروش');
  });

  it('exports a real PDF with embedded Persian font, pages and RTL text operators', async () => {
    const ctx = await ensureTestWorkspace();
    const note = await createNote(ctx, { title: 'گزارش پی‌دی‌اف' });
    const { json, html } = styledTableDoc();
    const paragraphs = Array.from({ length: 95 }, (_, i) => `<p>پاراگراف شماره ${i + 1} برای بررسی شکست صفحات و متن راست‌چین با English words و عدد ۱۲۳۴۵.</p>`).join('');
    const docJson: TiptapDoc = {
      type: 'doc',
      content: [
        ...(json.content ?? []),
        ...Array.from({ length: 95 }, (_, i) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: `پاراگراف شماره ${i + 1} برای بررسی شکست صفحات و متن راست‌چین با English words و عدد ۱۲۳۴۵.` }],
        })),
      ],
    };
    await saveNote(ctx, note.id, {
      title: 'گزارش پی‌دی‌اف',
      contentJson: docJson as unknown as Record<string, unknown>,
      contentHtml: `${html}${paragraphs}`,
      baseVersion: note.version,
      saveType: 'manual',
    });
    const pdf = await exportNote(ctx, note.id, 'pdf');
    expect(pdf.contentType).toBe('application/pdf');
    expect(pdf.fileName.endsWith('.pdf')).toBe(true);
    expect(pdf.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const document_ = await PDFDocument.load(pdf.buffer);
    // Long content must break onto several pages.
    expect(document_.getPageCount()).toBeGreaterThanOrEqual(3);
    // Extract the text back with MuPDF and verify the Persian content is really in the file.
    const parsed = mupdf.Document.openDocument(new Uint8Array(pdf.buffer), 'application/pdf');
    expect(parsed.countPages()).toBe(document_.getPageCount());
    const allText: string[] = [];
    for (let i = 0; i < parsed.countPages(); i += 1) {
      const page = parsed.loadPage(i) as unknown as { toStructuredText: (options?: Record<string, unknown>) => { asText: () => string } };
      allText.push(page.toStructuredText().asText());
    }
    const text = allText.join('\n');
    expect(text).toContain('جدول فروش فارسی');
    expect(text).toContain('شرح');
    expect(text).toContain('دفتر اداری');
    expect(text).toContain('English item');
    expect(text).toContain('English words');
    // Content continues on the later pages and page numbers are written.
    expect(allText[allText.length - 1]).toContain('پاراگراف');
    expect(text).toMatch(/\d+ \/ \d+/);
    // No missing glyph warnings for the Persian sample.
    expect(pdf.warnings).toEqual([]);
  });
});

describe('stage 2: search across sources', () => {
  it('finds notes by title, content, folder, tag, property and attachment name', async () => {
    const ctx = await ensureTestWorkspace();
    const folder = await createFolder(ctx, { name: 'گروه پژوهشی' });
    const tag = await createTag(ctx, { name: 'برچسب‌ویژه' });
    const prop = await createPropertyDefinition(ctx, { name: 'کد', type: 'text' });
    const note = await createNote(ctx, { folderId: folder.id, title: 'عنوان بی‌همتا' });
    const saved = await saveNote(ctx, note.id, {
      title: 'عنوان بی‌همتا',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'محتوای جست‌وجوپذیر با واژه‌ی specialkeyword' }] }] },
      contentHtml: '<p>محتوای جست‌وجوپذیر با واژه‌ی specialkeyword</p>',
      baseVersion: note.version,
      saveType: 'manual',
    });
    expect(saved.version).toBeGreaterThan(0);
    await setNoteTags(ctx, note.id, [tag.id]);
    await assignProperty(ctx, note.id, prop.id);
    await setPropertyValue(ctx, note.id, prop.id, 'مقدار-ویژه');
    await createAttachment(ctx, note.id, { fileName: 'گزارش-نهایی.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4\n%%EOF') });

    const byTitle = await searchNotes(ctx, { query: 'بی‌همتا' });
    expect(byTitle[0]?.id).toBe(note.id);
    expect(byTitle[0]?.matches).toContain('title');

    const byContent = await searchNotes(ctx, { query: 'specialkeyword' });
    expect(byContent[0]?.id).toBe(note.id);
    expect(byContent[0]?.matches).toContain('content');
    expect(byContent[0]?.snippet.toLowerCase()).toContain('specialkeyword');

    const byFolder = await searchNotes(ctx, { query: 'پژوهشی' });
    expect(byFolder.some((r) => r.id === note.id && r.matches?.includes('folder'))).toBe(true);

    const byTag = await searchNotes(ctx, { query: 'برچسب‌ویژه' });
    expect(byTag.some((r) => r.id === note.id && r.matches?.includes('tag'))).toBe(true);

    const byProperty = await searchNotes(ctx, { query: 'مقدار-ویژه' });
    expect(byProperty.some((r) => r.id === note.id && r.matches?.includes('property'))).toBe(true);

    const byAttachment = await searchNotes(ctx, { query: 'نهایی.pdf' });
    expect(byAttachment.some((r) => r.id === note.id && r.matches?.includes('attachment'))).toBe(true);

    // Tag filter.
    const tagFiltered = await searchNotes(ctx, { query: '', tagId: tag.id });
    expect(tagFiltered.map((r) => r.id)).toContain(note.id);
  });

  it('stays fast with thousands of notes and opens a note within the target time', async () => {
    const ctx = await ensureTestWorkspace();
    const [inbox] = await db
      .select()
      .from(folders)
      .where(and(eq(folders.workspaceId, ctx.workspaceId), eq(folders.systemKey, 'inbox')))
      .limit(1);
    const folderId = inbox?.id ?? (await createFolder(ctx, { name: 'انبوه' })).id;
    const total = 2500;
    const baseContent = 'این یک یادداشت آزمایشی برای سنجش عملکرد جست‌وجو در مجموعه داده بزرگ است. متن نمونه با واژه‌های فارسی و English mixed.';
    const doc: TiptapDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: baseContent }] }] };
    const rows = Array.from({ length: total }, (_, i) => ({
      workspaceId: ctx.workspaceId,
      folderId,
      title: `یادداشت انبوه شماره ${i + 1}`,
      contentJson: doc,
      contentHtml: `<p>${baseContent}</p>`,
      contentMarkdown: baseContent,
      sortOrder: i,
      version: 1,
      createdById: ctx.userId,
      updatedById: ctx.userId,
    }));
    for (let start = 0; start < rows.length; start += 500) {
      await db.insert(notes).values(rows.slice(start, start + 500));
    }
    // One note with a unique term for the search latency check.
    const special = await createNote(ctx, { folderId, title: 'یادداشت نشانه‌دار' });
    await saveNote(ctx, special.id, {
      title: 'یادداشت نشانه‌دار',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'واژه‌ی‌یکتای‌آزمون‌عملکرد در متن' }] }] },
      contentHtml: '<p>واژه‌ی‌یکتای‌آزمون‌عملکرد در متن</p>',
      baseVersion: special.version,
      saveType: 'manual',
    });

    // Warm-up, then measure three runs.
    await searchNotes(ctx, { query: 'واژه‌ی‌یکتای‌آزمون‌عملکرد' });
    const searchTimes: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const started = performance.now();
      const results = await searchNotes(ctx, { query: 'واژه‌ی‌یکتای‌آزمون‌عملکرد' });
      searchTimes.push(performance.now() - started);
      expect(results[0]?.id).toBe(special.id);
    }
    // Broad query across the whole dataset must also return quickly.
    const broadTimes: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const started = performance.now();
      const results = await searchNotes(ctx, { query: 'یادداشت' });
      broadTimes.push(performance.now() - started);
      expect(results.length).toBeGreaterThan(0);
    }
    // Opening a note.
    const openTimes: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const started = performance.now();
      const loaded = await getNote(ctx, special.id);
      openTimes.push(performance.now() - started);
      expect(loaded.id).toBe(special.id);
    }
    const best = (list: number[]) => Math.min(...list);
    console.log(
      `[perf] notes=${total + 1} search(unique) min=${best(searchTimes).toFixed(1)}ms ` +
        `search(broad) min=${best(broadTimes).toFixed(1)}ms open(min)=${best(openTimes).toFixed(1)}ms`,
    );
    expect(best(searchTimes)).toBeLessThan(300);
    expect(best(broadTimes)).toBeLessThan(300);
    expect(best(openTimes)).toBeLessThan(1000);
  });
});

describe('stage 2: backup, restore and Markdown', () => {
  it('backs up everything, restores in replace and merge modes, and imports/exports Markdown', async () => {
    const source = await ensureTestWorkspace();
    const folder = await createFolder(source, { name: 'پشتیبان‌گیری' });
    const note = await createNote(source, { folderId: folder.id, title: 'یادداشت پشتیبان' });
    const saved = await saveNote(source, note.id, saveInput(note.version, { title: 'یادداشت پشتیبان' }));
    const attachment = await createAttachment(source, saved.id, { fileName: 'تصویر.png', mimeType: 'image/png', data: PNG_BYTES });
    const base = await createBase(source, { name: 'پایه پشتیبان' });
    const canvas = await createCanvas(source, { title: 'بوم پشتیبان' });
    await updateCanvas(source, canvas.id, {
      data: { cards: [{ id: 'c-1', type: 'text', x: 1, y: 2, width: 200, height: 100, text: 'سلام' }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
    });

    const backup = await createBackup(source);
    expect(backup.format).toBe('negar-backup-v1');
    expect(backup.notes.some((n) => n.id === saved.id)).toBe(true);
    const backupAttachment = backup.attachments.find((a) => a.id === attachment.id);
    expect(backupAttachment?.contentBase64).toBe(PNG_BYTES.toString('base64'));

    // Export Markdown ZIP.
    const zipBuffer = await exportAllMarkdownZip(source);
    const zip = await JSZip.loadAsync(zipBuffer);
    const mdFiles = Object.keys(zip.files).filter((name) => name.endsWith('.md'));
    expect(mdFiles.length).toBeGreaterThanOrEqual(1);

    // Import Markdown as a new note.
    const imported = await importMarkdownNote(source, {
      title: 'واردشده',
      folderId: folder.id,
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'متن واردشده' }] }] },
      contentHtml: '<p>متن واردشده با <strong>پررنگ</strong></p>',
    });
    expect(imported.title).toBe('واردشده');
    expect(imported.contentHtml).toContain('متن واردشده');

    // Restore into a brand new workspace in merge mode: IDs are remapped but content arrives.
    const target = await ensureTestWorkspace();
    const merged = await restoreBackup(target, { mode: 'merge', backup });
    expect(merged.restored.notes).toBeGreaterThanOrEqual(backup.notes.length);
    expect(merged.restored.bases).toBe(1);
    expect(merged.restored.canvases).toBe(1);
    expect(merged.restored.attachments).toBeGreaterThanOrEqual(1);
    const targetSnapshot = await getWorkspaceSnapshot(target);
    const restoredNote = targetSnapshot.notes.find((n) => n.title === 'یادداشت پشتیبان');
    expect(restoredNote).toBeTruthy();
    // The restored attachment is readable from storage.
    const restoredDetail = await getNote(target, restoredNote!.id);
    expect(restoredDetail.attachments.length).toBe(1);
    const restoredFile = await getAttachmentWithContent(target, restoredDetail.attachments[0].id);
    expect(restoredFile.data.equals(PNG_BYTES)).toBe(true);
    const targetBases = await listBases(target);
    expect(targetBases.map((b) => b.name)).toContain('پایه پشتیبان');
    const targetCanvases = await listCanvases(target);
    expect(targetCanvases.map((c) => c.title)).toContain('بوم پشتیبان');
    // Base and canvas references are remapped to the new note IDs.
    const baseRows = await queryBaseRows(target, { folderIds: null, filters: [], sorts: [] });
    expect(baseRows.some((r) => r.id === restoredNote!.id)).toBe(true);

    // Replace mode in the same workspace: IDs are preserved and newer local data is removed.
    await createNote(source, { title: 'یادداشت قدیمی که باید حذف شود' });
    const replaced = await restoreBackup(source, { mode: 'replace', backup });
    expect(replaced.mode).toBe('replace');
    const replacedSnapshot = await getWorkspaceSnapshot(source);
    expect(replacedSnapshot.notes.some((n) => n.title === 'یادداشت قدیمی که باید حذف شود')).toBe(false);
    expect(replacedSnapshot.notes.some((n) => n.id === saved.id)).toBe(true);
    expect(replacedSnapshot.folders.some((f) => f.id === folder.id)).toBe(true);
    const replacedNote = await getNote(source, saved.id);
    expect(replacedNote.attachments.map((a) => a.id)).toContain(attachment.id);

    // Replace mode into another workspace in the same database: IDs that belong to other
    // workspaces are replaced by fresh ones, so the restore still succeeds without clashes.
    const replaceTarget = await ensureTestWorkspace();
    const crossReplace = await restoreBackup(replaceTarget, { mode: 'replace', backup });
    expect(crossReplace.restored.notes).toBeGreaterThanOrEqual(backup.notes.length);
    const crossSnapshot = await getWorkspaceSnapshot(replaceTarget);
    expect(crossSnapshot.notes.some((n) => n.title === 'یادداشت پشتیبان')).toBe(true);

    // Invalid backup is rejected.
    await expectAppError(
      restoreBackup(target, { mode: 'merge', backup: { ...backup, format: 'wrong' } as unknown as BackupFile }),
      'BACKUP_INVALID',
      422,
    );
  });
});
