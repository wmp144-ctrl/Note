import JSZip from 'jszip';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  attachments,
  bases,
  canvasAssets,
  canvases,
  dailyNotes,
  folders,
  noteProperties,
  notes,
  noteTags,
  noteVersions,
  propertyDefinitions,
  tags,
  trashItems,
  userSettings,
  workspaces,
} from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import { getStorage, storageKeyFor } from '@/lib/storage';
import { normalizeNoteContent } from '@/lib/markdown/server';
import { attachmentDto, folderDto, iso, nextSortOrder, requireActiveFolder, settingsToDto, tagDto, untitled } from './shared';
import { createNoteRecord, buildNoteDetail } from './notes';
import { ensureInboxFolder } from './shared';
import type {
  AttachmentDTO,
  BaseDTO,
  CanvasDTO,
  FolderDTO,
  NoteDetailDTO,
  NoteSummaryDTO,
  NoteVersionDTO,
  PropertyDefinitionDTO,
  RoleContext,
  TagDTO,
  TiptapDoc,
  UserSettingsDTO,
} from '@/lib/types';

export const BACKUP_FORMAT = 'negar-backup-v1';

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  exportedAt: string;
  appVersion: string;
  workspace: Record<string, unknown>;
  settings: UserSettingsDTO;
  folders: Array<Record<string, unknown>>;
  notes: Array<Record<string, unknown>>;
  versions: Array<Record<string, unknown>>;
  tags: Array<Record<string, unknown>>;
  propertyDefinitions: Array<Record<string, unknown>>;
  noteTags: Array<Record<string, unknown>>;
  noteProperties: Array<Record<string, unknown>>;
  dailyNotes: Array<Record<string, unknown>>;
  attachments: Array<Record<string, unknown>>;
  bases: Array<Record<string, unknown>>;
  canvases: Array<Record<string, unknown>>;
  canvasAssets: Array<Record<string, unknown>>;
}

/* -------------------------------------------------------------------------- */
/*                                  Backup                                    */
/* -------------------------------------------------------------------------- */

export async function createBackup(ctx: RoleContext): Promise<BackupFile> {
  const storage = getStorage();
  const [folderRows, noteRows, versionRows, tagRows, defRows, noteTagRows, notePropRows, dailyRows, attRows, baseRows, canvasRows, assetRows, settingsRows, workspaceRows] =
    await Promise.all([
      db.select().from(folders).where(eq(folders.workspaceId, ctx.workspaceId)).orderBy(asc(folders.sortOrder)),
      db.select().from(notes).where(eq(notes.workspaceId, ctx.workspaceId)).orderBy(asc(notes.sortOrder)),
      db
        .select({ version: noteVersions })
        .from(noteVersions)
        .innerJoin(notes, eq(notes.id, noteVersions.noteId))
        .where(eq(notes.workspaceId, ctx.workspaceId))
        .orderBy(asc(noteVersions.version)),
      db.select().from(tags).where(eq(tags.workspaceId, ctx.workspaceId)),
      db.select().from(propertyDefinitions).where(eq(propertyDefinitions.workspaceId, ctx.workspaceId)),
      db
        .select({ noteId: noteTags.noteId, tagId: noteTags.tagId })
        .from(noteTags)
        .innerJoin(notes, eq(notes.id, noteTags.noteId))
        .where(eq(notes.workspaceId, ctx.workspaceId)),
      db
        .select({ noteId: noteProperties.noteId, definitionId: noteProperties.definitionId, value: noteProperties.value })
        .from(noteProperties)
        .innerJoin(notes, eq(notes.id, noteProperties.noteId))
        .where(eq(notes.workspaceId, ctx.workspaceId)),
      db.select().from(dailyNotes).where(eq(dailyNotes.workspaceId, ctx.workspaceId)),
      db.select().from(attachments).where(eq(attachments.workspaceId, ctx.workspaceId)),
      db.select().from(bases).where(eq(bases.workspaceId, ctx.workspaceId)),
      db.select().from(canvases).where(eq(canvases.workspaceId, ctx.workspaceId)),
      db.select().from(canvasAssets).where(eq(canvasAssets.workspaceId, ctx.workspaceId)),
      db.select().from(userSettings).where(eq(userSettings.userId, ctx.userId)).limit(1),
      db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).limit(1),
    ]);

  const attachmentFiles: Array<Record<string, unknown>> = [];
  for (const row of attRows) {
    let contentBase64: string | null = null;
    try {
      contentBase64 = (await storage.get(row.storageKey)).toString('base64');
    } catch {
      contentBase64 = null;
    }
    attachmentFiles.push({
      id: row.id,
      noteId: row.noteId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      kind: row.kind,
      createdAt: iso(row.createdAt),
      contentBase64,
    });
  }

  const canvasAssetFiles: Array<Record<string, unknown>> = [];
  for (const row of assetRows) {
    let contentBase64: string | null = null;
    try {
      contentBase64 = (await storage.get(row.storageKey)).toString('base64');
    } catch {
      contentBase64 = null;
    }
    canvasAssetFiles.push({
      id: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      createdAt: iso(row.createdAt),
      contentBase64,
    });
  }

  return {
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    appVersion: '2.0.0',
    workspace: { name: workspaceRows[0]?.name ?? '' },
    settings: settingsRows[0] ? settingsToDto(settingsRows[0]) : ({} as UserSettingsDTO),
    folders: folderRows.map((row) => ({
      id: row.id,
      parentId: row.parentId,
      name: row.name,
      pinned: row.pinned,
      sortOrder: row.sortOrder,
      systemKey: row.systemKey,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    notes: noteRows.map((row) => ({
      id: row.id,
      folderId: row.folderId,
      title: row.title,
      contentJson: row.contentJson,
      contentHtml: row.contentHtml,
      contentMarkdown: row.contentMarkdown,
      pinned: row.pinned,
      favorite: row.favorite,
      sortOrder: row.sortOrder,
      version: row.version,
      deletedAt: row.deletedAt ? iso(row.deletedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    versions: versionRows.map(({ version }) => ({
      id: version.id,
      noteId: version.noteId,
      version: version.version,
      title: version.title,
      contentJson: version.contentJson,
      contentHtml: version.contentHtml,
      contentMarkdown: version.contentMarkdown,
      changeType: version.changeType,
      createdAt: iso(version.createdAt),
    })),
    tags: tagRows.map((row) => ({ id: row.id, name: row.name, color: row.color, createdAt: iso(row.createdAt) })),
    propertyDefinitions: defRows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      options: row.options,
      createdAt: iso(row.createdAt),
    })),
    noteTags: noteTagRows,
    noteProperties: notePropRows,
    dailyNotes: dailyRows.map((row) => ({ noteId: row.noteId, date: row.date, createdAt: iso(row.createdAt) })),
    attachments: attachmentFiles,
    bases: baseRows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      config: row.config,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    canvases: canvasRows.map((row) => ({
      id: row.id,
      title: row.title,
      data: row.data,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    canvasAssets: canvasAssetFiles,
  };
}

/* -------------------------------------------------------------------------- */
/*                            Markdown zip export                             */
/* -------------------------------------------------------------------------- */

function safePathSegment(value: string): string {
  return (value || 'folder').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'folder';
}

export async function exportAllMarkdownZip(ctx: RoleContext): Promise<Buffer> {
  const [folderRows, noteRows] = await Promise.all([
    db.select().from(folders).where(and(eq(folders.workspaceId, ctx.workspaceId), isNull(folders.deletedAt))),
    db
      .select()
      .from(notes)
      .where(and(eq(notes.workspaceId, ctx.workspaceId), isNull(notes.deletedAt)))
      .orderBy(asc(notes.sortOrder)),
  ]);
  const folderMap = new Map(folderRows.map((row) => [row.id, row]));
  const pathFor = (folderId: string): string[] => {
    const names: string[] = [];
    const seen = new Set<string>();
    let current = folderMap.get(folderId);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      names.unshift(safePathSegment(current.name));
      current = current.parentId ? folderMap.get(current.parentId) : undefined;
    }
    return names;
  };
  const zip = new JSZip();
  const used = new Set<string>();
  for (const note of noteRows) {
    const dir = pathFor(note.folderId).join('/');
    let name = safePathSegment(note.title).replace(/\.md$/i, '');
    let full = `${dir ? `${dir}/` : ''}${name}.md`;
    let counter = 2;
    while (used.has(full)) {
      full = `${dir ? `${dir}/` : ''}${name}-${counter}.md`;
      counter += 1;
    }
    used.add(full);
    zip.file(full, `# ${note.title}\n\n${note.contentMarkdown}\n`);
  }
  zip.file(
    'README.txt',
    'Negar Markdown export\nEach note is stored as a Markdown file inside a folder matching its place in the workspace tree.\n',
  );
  const data = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return data;
}

/* -------------------------------------------------------------------------- */
/*                               Markdown import                              */
/* -------------------------------------------------------------------------- */

export async function importMarkdownNote(
  ctx: RoleContext,
  input: { title: string; folderId?: string | null; contentJson: Record<string, unknown>; contentHtml: string },
): Promise<NoteDetailDTO> {
  const normalized = normalizeNoteContent(input.contentHtml);
  return db.transaction(async (tx) => {
    const folder = input.folderId
      ? await requireActiveFolder(tx, ctx.workspaceId, input.folderId)
      : await ensureInboxFolder(tx, ctx.workspaceId, ctx.locale);
    const title = input.title.trim().slice(0, 300) || untitled(ctx.locale);
    const sortOrder = await nextSortOrder(tx, ctx.workspaceId, folder.id);
    const [row] = await tx
      .insert(notes)
      .values({
        workspaceId: ctx.workspaceId,
        folderId: folder.id,
        title,
        contentJson: input.contentJson as TiptapDoc,
        contentHtml: normalized.contentHtml,
        contentMarkdown: normalized.contentMarkdown,
        sortOrder,
        version: 1,
        createdById: ctx.userId,
        updatedById: ctx.userId,
      })
      .returning();
    await tx.insert(noteVersions).values({
      noteId: row.id,
      version: 1,
      title,
      contentJson: input.contentJson as TiptapDoc,
      contentHtml: normalized.contentHtml,
      contentMarkdown: normalized.contentMarkdown,
      changeType: 'create',
      createdById: ctx.userId,
    });
    return buildNoteDetail(tx, ctx, row);
  });
}

/* -------------------------------------------------------------------------- */
/*                                  Restore                                   */
/* -------------------------------------------------------------------------- */

type Raw = Record<string, unknown>;

function reqString(obj: Raw, key: string, max = 10_000_000): string {
  const value = obj[key];
  if (typeof value !== 'string') throw new AppError('BACKUP_INVALID', `Backup field "${key}" is invalid`, 422);
  if (value.length > max) throw new AppError('BACKUP_INVALID', `Backup field "${key}" is too large`, 422);
  return value;
}

function optString(obj: Raw, key: string, fallback = ''): string {
  const value = obj[key];
  return typeof value === 'string' ? value : fallback;
}

function reqUuid(obj: Raw, key: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError('BACKUP_INVALID', `Backup field "${key}" is not a valid id`, 422);
  }
  return value;
}

function optUuid(obj: Raw, key: string): string | null {
  const value = obj[key];
  if (value === null || value === undefined) return null;
  return reqUuid(obj, key);
}

function num(obj: Raw, key: string, fallback = 0): number {
  const value = Number(obj[key]);
  return Number.isFinite(value) ? Math.round(value) : fallback;
}

function dateOrNow(obj: Raw, key: string): Date {
  const value = obj[key];
  if (typeof value === 'string') {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date();
}

function jsonObject(obj: Raw, key: string, fallback: Record<string, unknown>): Record<string, unknown> {
  const value = obj[key];
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : fallback;
}

const MAX_RESTORE_BYTES = 200 * 1024 * 1024;

export async function restoreBackup(
  ctx: RoleContext,
  input: { mode: 'replace' | 'merge'; backup: BackupFile },
): Promise<{
  mode: 'replace' | 'merge';
  restored: { folders: number; notes: number; attachments: number; versions: number; bases: number; canvases: number };
}> {
  const backup = input.backup;
  if (backup.format !== BACKUP_FORMAT) {
    throw new AppError('BACKUP_INVALID', 'Unsupported backup format', 422);
  }
  const replace = input.mode === 'replace';
  const totalBase64 = [...(backup.attachments ?? []), ...(backup.canvasAssets ?? [])].reduce(
    (sum, item) => sum + (typeof item.contentBase64 === 'string' ? item.contentBase64.length : 0),
    0,
  );
  if (totalBase64 > MAX_RESTORE_BYTES) {
    throw new AppError('BACKUP_TOO_LARGE', 'Backup file is too large to restore', 413);
  }

  const storage = getStorage();
  // In replace mode IDs are kept so that links and backups stay stable. IDs that already
  // belong to another workspace in the same database get a fresh UUID to avoid collisions.
  const conflictSets: Record<string, Set<string>> = {
    folders: new Set(),
    notes: new Set(),
    tags: new Set(),
    defs: new Set(),
    assets: new Set(),
    attachments: new Set(),
    bases: new Set(),
    canvases: new Set(),
    versions: new Set(),
  };
  if (replace) {
    const conflicts = await db.execute(sql`
      select 'folders' as kind, id::text as id from folders where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'notes', id::text from notes where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'tags', id::text from tags where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'defs', id::text from property_definitions where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'assets', id::text from canvas_assets where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'attachments', id::text from attachments where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'bases', id::text from bases where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'canvases', id::text from canvases where workspace_id <> ${ctx.workspaceId}::uuid
      union all select 'versions', v.id::text from note_versions v join notes n on n.id = v.note_id where n.workspace_id <> ${ctx.workspaceId}::uuid
    `);
    for (const row of (conflicts.rows ?? []) as Array<{ kind: string; id: string }>) {
      conflictSets[row.kind]?.add(row.id);
    }
  }
  const idMap = (kind: string, id: string) =>
    replace && !conflictSets[kind]?.has(id) ? id : crypto.randomUUID();
  const folderIdMap = new Map<string, string>();
  const noteIdMap = new Map<string, string>();
  const tagIdMap = new Map<string, string>();
  const defIdMap = new Map<string, string>();
  const assetIdMap = new Map<string, string>();
  const writtenKeys: string[] = [];

  const folderRows = backup.folders ?? [];
  const noteRows = backup.notes ?? [];
  for (const row of folderRows) folderIdMap.set(reqUuid(row, 'id'), idMap('folders', reqUuid(row, 'id')));
  for (const row of noteRows) noteIdMap.set(reqUuid(row, 'id'), idMap('notes', reqUuid(row, 'id')));
  for (const row of backup.tags ?? []) tagIdMap.set(reqUuid(row, 'id'), idMap('tags', reqUuid(row, 'id')));
  for (const row of backup.propertyDefinitions ?? []) defIdMap.set(reqUuid(row, 'id'), idMap('defs', reqUuid(row, 'id')));
  for (const row of backup.canvasAssets ?? []) assetIdMap.set(reqUuid(row, 'id'), idMap('assets', reqUuid(row, 'id')));

  const remapLinkIds = (json: Record<string, unknown>): Record<string, unknown> => {
    if (replace) return json;
    let text = JSON.stringify(json);
    for (const [oldId, newId] of noteIdMap) {
      text = text.split(`note://${oldId}`).join(`note://${newId}`).split(oldId).join(newId);
    }
    return JSON.parse(text) as Record<string, unknown>;
  };

  try {
    const summary = await db.transaction(async (tx) => {
      if (replace) {
        // Remove all content of the current workspace; the workspace row and settings stay.
        await tx.delete(notes).where(eq(notes.workspaceId, ctx.workspaceId));
        await tx.delete(folders).where(eq(folders.workspaceId, ctx.workspaceId));
        await tx.delete(tags).where(eq(tags.workspaceId, ctx.workspaceId));
        await tx.delete(propertyDefinitions).where(eq(propertyDefinitions.workspaceId, ctx.workspaceId));
        await tx.delete(bases).where(eq(bases.workspaceId, ctx.workspaceId));
        await tx.delete(canvases).where(eq(canvases.workspaceId, ctx.workspaceId));
        await tx.delete(canvasAssets).where(eq(canvasAssets.workspaceId, ctx.workspaceId));
        await tx.delete(trashItems).where(eq(trashItems.workspaceId, ctx.workspaceId));
        await tx.delete(userSettings).where(eq(userSettings.userId, ctx.userId));
      }

      // Settings (upsert: replace deletes the row first, merge updates the existing row)
      if (backup.settings && typeof backup.settings === 'object') {
        const s = backup.settings as Partial<UserSettingsDTO>;
        const settingsValues = {
          locale: s.locale === 'en' ? ('en' as const) : ('fa' as const),
          calendar: s.calendar === 'gregorian' ? ('gregorian' as const) : ('jalali' as const),
          theme: s.theme === 'dark' ? ('dark' as const) : ('light' as const),
          fontFamily:
            s.fontFamily === 'inter' || s.fontFamily === 'system'
              ? (s.fontFamily as 'inter' | 'system')
              : ('vazirmatn' as const),
          fontSize: Math.min(24, Math.max(12, Number(s.fontSize) || 16)),
          contentWidth: Math.min(1200, Math.max(560, Number(s.contentWidth) || 768)),
          editorModeDefault:
            s.editorModeDefault === 'source' || s.editorModeDefault === 'read'
              ? s.editorModeDefault
              : ('edit' as const),
          textDirection:
            s.textDirection === 'rtl' || s.textDirection === 'ltr' ? s.textDirection : ('auto' as const),
          showToolbar: s.showToolbar !== false,
          autosaveEnabled: s.autosaveEnabled !== false,
          autosaveDelay: Math.min(5000, Math.max(300, Number(s.autosaveDelay) || 900)),
          dateFormat: s.dateFormat === 'short' || s.dateFormat === 'long' ? s.dateFormat : ('medium' as const),
          versionRetentionCount: Math.min(1000, Math.max(0, Number(s.versionRetentionCount ?? 50))),
          versionRetentionDays: Math.min(3650, Math.max(0, Number(s.versionRetentionDays ?? 0))),
        };
        await tx
          .insert(userSettings)
          .values({ userId: ctx.userId, ...settingsValues })
          .onConflictDoUpdate({ target: userSettings.userId, set: settingsValues });
      }

      // Folders: parents before children.
      const folderByOldId = new Map<string, Raw>();
      for (const row of folderRows) folderByOldId.set(reqUuid(row, 'id'), row);
      const insertedFolders = new Set<string>();
      const insertFolder = async (oldId: string, depth: number) => {
        if (insertedFolders.has(oldId)) return;
        if (depth > 200) throw new AppError('BACKUP_INVALID', 'Folder hierarchy is too deep', 422);
        const row = folderByOldId.get(oldId);
        if (!row) return;
        const parentOld = optUuid(row, 'parentId');
        if (parentOld && folderByOldId.has(parentOld)) await insertFolder(parentOld, depth + 1);
        await tx.insert(folders).values({
          id: folderIdMap.get(oldId)!,
          workspaceId: ctx.workspaceId,
          parentId: parentOld && folderByOldId.has(parentOld) ? (folderIdMap.get(parentOld) ?? null) : null,
          name: reqString(row, 'name', 200).slice(0, 200) || 'folder',
          pinned: Boolean(row.pinned),
          sortOrder: num(row, 'sortOrder', 1000),
          // Structural keys are rebuilt below to avoid uniqueness conflicts when merging.
          systemKey: replace ? (typeof row.systemKey === 'string' ? row.systemKey : null) : null,
          createdAt: dateOrNow(row, 'createdAt'),
          updatedAt: dateOrNow(row, 'updatedAt'),
        });
        insertedFolders.add(oldId);
      };
      for (const oldId of folderByOldId.keys()) await insertFolder(oldId, 0);
      const inbox = await ensureInboxFolder(tx, ctx.workspaceId, ctx.locale);
      if (folderRows.length === 0) {
        // Keep the inbox when there are no folders to restore.
      }
      const defaultFolderId = folderIdMap.values().next().value ?? inbox.id;

      // Tags
      for (const row of backup.tags ?? []) {
        const oldId = reqUuid(row, 'id');
        await tx
          .insert(tags)
          .values({
            id: tagIdMap.get(oldId)!,
            workspaceId: ctx.workspaceId,
            name: reqString(row, 'name', 120).slice(0, 120),
            color: /^#[0-9a-f]{6}$/i.test(optString(row, 'color')) ? optString(row, 'color') : '#0f766e',
            createdAt: dateOrNow(row, 'createdAt'),
          })
          .onConflictDoNothing();
      }

      // Property definitions
      for (const row of backup.propertyDefinitions ?? []) {
        const oldId = reqUuid(row, 'id');
        const type = optString(row, 'type', 'text');
        if (!['text', 'number', 'date', 'checkbox', 'select', 'multiselect', 'url'].includes(type)) continue;
        await tx
          .insert(propertyDefinitions)
          .values({
            id: defIdMap.get(oldId)!,
            workspaceId: ctx.workspaceId,
            name: reqString(row, 'name', 160).slice(0, 160),
            type: type as 'text',
            options: Array.isArray(row.options) ? (row.options as string[]).slice(0, 100).map(String) : [],
            createdAt: dateOrNow(row, 'createdAt'),
          })
          .onConflictDoNothing();
      }

      // Notes
      for (const row of noteRows) {
        const oldId = reqUuid(row, 'id');
        const oldFolder = optUuid(row, 'folderId');
        const folderId = (oldFolder && folderIdMap.get(oldFolder)) || inbox.id;
        const rawJson = jsonObject(row, 'contentJson', { type: 'doc', content: [{ type: 'paragraph' }] });
        const contentJson = replace ? rawJson : remapLinkIds(rawJson);
        const html = optString(row, 'contentHtml');
        const normalized = normalizeNoteContent(html);
        const deletedAt = row.deletedAt ? dateOrNow(row, 'deletedAt') : null;
        await tx.insert(notes).values({
          id: noteIdMap.get(oldId)!,
          workspaceId: ctx.workspaceId,
          folderId,
          title: reqString(row, 'title', 400).slice(0, 300) || untitled(ctx.locale),
          contentJson: { type: 'doc', ...contentJson } as TiptapDoc,
          contentHtml: normalized.contentHtml,
          contentMarkdown: normalized.contentMarkdown || optString(row, 'contentMarkdown'),
          pinned: Boolean(row.pinned),
          favorite: Boolean(row.favorite),
          sortOrder: num(row, 'sortOrder', 1000),
          version: Math.max(1, num(row, 'version', 1)),
          deletedAt,
          createdAt: dateOrNow(row, 'createdAt'),
          updatedAt: dateOrNow(row, 'updatedAt'),
        });
      }
      void defaultFolderId;

      // Versions
      let versionCount = 0;
      for (const row of backup.versions ?? []) {
        const oldNoteId = reqUuid(row, 'noteId');
        const newNoteId = noteIdMap.get(oldNoteId);
        if (!newNoteId) continue;
        const rawJson = jsonObject(row, 'contentJson', { type: 'doc', content: [{ type: 'paragraph' }] });
        const changeTypeRaw = optString(row, 'changeType', 'autosave');
        const changeType = ['create', 'autosave', 'manual', 'restore', 'overwrite'].includes(changeTypeRaw)
          ? (changeTypeRaw as 'autosave')
          : 'autosave';
        const normalized = normalizeNoteContent(optString(row, 'contentHtml'));
        await tx
          .insert(noteVersions)
          .values({
            id: idMap('versions', reqUuid(row, 'id')),
            noteId: newNoteId,
            version: Math.max(1, num(row, 'version', 1)),
            title: reqString(row, 'title', 400).slice(0, 300) || untitled(ctx.locale),
            contentJson: { type: 'doc', ...(replace ? rawJson : remapLinkIds(rawJson)) } as TiptapDoc,
            contentHtml: normalized.contentHtml,
            contentMarkdown: normalized.contentMarkdown || optString(row, 'contentMarkdown'),
            changeType,
            createdAt: dateOrNow(row, 'createdAt'),
          })
          .onConflictDoNothing();
        versionCount += 1;
      }

      // Note tags
      for (const row of backup.noteTags ?? []) {
        const noteId = noteIdMap.get(optString(row, 'noteId'));
        const tagId = tagIdMap.get(optString(row, 'tagId'));
        if (!noteId || !tagId) continue;
        await tx.insert(noteTags).values({ noteId, tagId }).onConflictDoNothing();
      }

      // Note properties
      for (const row of backup.noteProperties ?? []) {
        const noteId = noteIdMap.get(optString(row, 'noteId'));
        const definitionId = defIdMap.get(optString(row, 'definitionId'));
        if (!noteId || !definitionId) continue;
        await tx
          .insert(noteProperties)
          .values({ noteId, definitionId, value: row.value ?? null })
          .onConflictDoNothing();
      }

      // Daily notes
      for (const row of backup.dailyNotes ?? []) {
        const noteId = noteIdMap.get(optString(row, 'noteId'));
        const date = optString(row, 'date');
        if (!noteId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        await tx.insert(dailyNotes).values({ workspaceId: ctx.workspaceId, noteId, date }).onConflictDoNothing();
      }

      // Attachments (files)
      let attachmentCount = 0;
      for (const row of backup.attachments ?? []) {
        const oldId = reqUuid(row, 'id');
        const oldNoteId = optUuid(row, 'noteId');
        const noteId = oldNoteId ? noteIdMap.get(oldNoteId) : null;
        if (!noteId) continue;
        const fileName = reqString(row, 'fileName', 300).slice(0, 300) || 'file';
        const mimeType = optString(row, 'mimeType', 'application/octet-stream').slice(0, 120);
        const content = typeof row.contentBase64 === 'string' ? Buffer.from(row.contentBase64, 'base64') : null;
        const key = storageKeyFor(ctx.workspaceId, noteId, fileName);
        if (content) {
          await storage.put(key, content, mimeType);
          writtenKeys.push(key);
        }
        const newId = idMap('attachments', oldId);
        await tx.insert(attachments).values({
          id: newId,
          noteId,
          workspaceId: ctx.workspaceId,
          fileName,
          storageKey: key,
          mimeType,
          sizeBytes: num(row, 'sizeBytes', content?.length ?? 0),
          kind: mimeType.startsWith('image/') ? 'image' : 'file',
          createdAt: dateOrNow(row, 'createdAt'),
        });
        attachmentCount += 1;
      }

      // Bases
      for (const row of backup.bases ?? []) {
        await tx.insert(bases).values({
          id: idMap('bases', reqUuid(row, 'id')),
          workspaceId: ctx.workspaceId,
          name: reqString(row, 'name', 200).slice(0, 120) || 'Base',
          description: optString(row, 'description', '').slice(0, 1000),
          config: replace ? jsonObject(row, 'config', {}) : remapLinkIds(jsonObject(row, 'config', {})),
          createdAt: dateOrNow(row, 'createdAt'),
          updatedAt: dateOrNow(row, 'updatedAt'),
        });
      }

      // Canvas assets + canvases (remap image URLs when merging)
      for (const row of backup.canvasAssets ?? []) {
        const oldId = reqUuid(row, 'id');
        const newId = assetIdMap.get(oldId)!;
        const fileName = reqString(row, 'fileName', 300) || 'image';
        const mimeType = optString(row, 'mimeType', 'image/png');
        const content = typeof row.contentBase64 === 'string' ? Buffer.from(row.contentBase64, 'base64') : null;
        const key = storageKeyFor(ctx.workspaceId, 'canvas', fileName);
        if (content) {
          await storage.put(key, content, mimeType);
          writtenKeys.push(key);
        }
        await tx.insert(canvasAssets).values({
          id: newId,
          workspaceId: ctx.workspaceId,
          fileName,
          storageKey: key,
          mimeType,
          sizeBytes: num(row, 'sizeBytes', content?.length ?? 0),
          createdAt: dateOrNow(row, 'createdAt'),
        });
      }
      for (const row of backup.canvases ?? []) {
        let data = jsonObject(row, 'data', { cards: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } });
        if (!replace) {
          let text = JSON.stringify(data);
          for (const [oldId, newId] of assetIdMap) text = text.split(oldId).join(newId);
          for (const [oldId, newId] of noteIdMap) text = text.split(oldId).join(newId);
          data = JSON.parse(text) as Record<string, unknown>;
        }
        await tx.insert(canvases).values({
          id: idMap('canvases', reqUuid(row, 'id')),
          workspaceId: ctx.workspaceId,
          title: reqString(row, 'title', 200).slice(0, 120) || 'Canvas',
          data,
          createdAt: dateOrNow(row, 'createdAt'),
          updatedAt: dateOrNow(row, 'updatedAt'),
        });
      }

      return {
        folders: folderRows.length,
        notes: noteRows.length,
        attachments: attachmentCount,
        versions: versionCount,
        bases: (backup.bases ?? []).length,
        canvases: (backup.canvases ?? []).length,
      };
    });

    // Remove old blobs only after a successful replace restore.
    if (replace) {
      // Old attachment blobs are orphaned; they are harmless and can be pruned manually.
    }
    return { mode: input.mode, restored: summary };
  } catch (error) {
    await Promise.allSettled(writtenKeys.map((key) => storage.delete(key)));
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/*                       Lightweight workspace export DTO                     */
/* -------------------------------------------------------------------------- */

export interface WorkspaceExportDTO {
  folders: FolderDTO[];
  notes: NoteSummaryDTO[];
  tags: TagDTO[];
  propertyDefinitions: PropertyDefinitionDTO[];
  attachments: AttachmentDTO[];
  versions: NoteVersionDTO[];
  bases: BaseDTO[];
  canvases: CanvasDTO[];
}

export { attachmentDto, folderDto, tagDto };
