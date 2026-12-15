import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { attachments } from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import { getStorage } from '@/lib/storage';
import { buildDocx } from './docx-export';
import { collectAttachmentIds, type ExportAttachment } from './export-doc';
import { buildPdf } from './pdf-export';
import { getNote } from './notes';
import type { RoleContext } from '@/lib/types';

export type ExportFormat = 'md' | 'docx' | 'pdf';

async function loadExportAttachments(
  ctx: RoleContext,
  noteId: string,
  attachmentIds: string[],
): Promise<ExportAttachment[]> {
  if (attachmentIds.length === 0) return [];
  const rows = await db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.noteId, noteId),
        eq(attachments.workspaceId, ctx.workspaceId),
        inArray(attachments.id, attachmentIds),
      ),
    );
  const storage = getStorage();
  const result: ExportAttachment[] = [];
  for (const row of rows) {
    try {
      const data = await storage.get(row.storageKey);
      result.push({ id: row.id, fileName: row.fileName, mimeType: row.mimeType, data });
    } catch {
      // Missing blob: export continues and renders the image alt text instead.
    }
  }
  return result;
}

export function safeExportFileName(title: string, extension: string): string {
  const base = (title || 'note')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'note';
  return `${base}.${extension}`;
}

export async function exportNote(
  ctx: RoleContext,
  noteId: string,
  format: ExportFormat,
): Promise<{ buffer: Buffer; fileName: string; contentType: string; warnings: string[] }> {
  const note = await getNote(ctx, noteId);
  if (format === 'md') {
    const body = `# ${note.title}\n\n${note.contentMarkdown}\n`;
    return {
      buffer: Buffer.from(body, 'utf8'),
      fileName: safeExportFileName(note.title, 'md'),
      contentType: 'text/markdown; charset=utf-8',
      warnings: [],
    };
  }

  if (note.contentJson.content && note.contentJson.content.length === 0) {
    throw new AppError('NOTE_EMPTY', 'This note has no content to export', 422);
  }

  const attachmentIds = collectAttachmentIds(note.contentJson);
  const exportAttachments = await loadExportAttachments(ctx, noteId, attachmentIds);

  if (format === 'docx') {
    const { buffer, warnings } = await buildDocx({
      title: note.title,
      doc: note.contentJson,
      attachments: exportAttachments,
      locale: ctx.locale,
    });
    return {
      buffer,
      fileName: safeExportFileName(note.title, 'docx'),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      warnings,
    };
  }

  const buffer = await buildPdf({
    title: note.title,
    doc: note.contentJson,
    attachments: exportAttachments,
    locale: ctx.locale,
  });
  const warnings: string[] = [];
  for (const id of attachmentIds) {
    const found = exportAttachments.find((item) => item.id === id);
    if (!found) warnings.push('image-not-embedded');
  }
  return {
    buffer,
    fileName: safeExportFileName(note.title, 'pdf'),
    contentType: 'application/pdf',
    warnings,
  };
}

export function contentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${asciiFallback || 'note'}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
