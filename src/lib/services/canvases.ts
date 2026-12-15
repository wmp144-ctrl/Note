import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { canvasAssets, canvases, type CanvasRow } from '@/lib/db/schema';
import { AppError } from '@/lib/errors';
import { getStorage, storageKeyFor } from '@/lib/storage';
import { iso, sanitizeFileName } from './shared';
import type {
  CanvasAssetDTO,
  CanvasDTO,
  CanvasDataDTO,
  RoleContext,
} from '@/lib/types';

export const MAX_CANVAS_ASSET_BYTES = 10 * 1024 * 1024;
const ALLOWED_CANVAS_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
]);

const EMPTY_DATA: CanvasDataDTO = { cards: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };

function normalizeData(raw: unknown): CanvasDataDTO {
  const input = (raw ?? {}) as Partial<CanvasDataDTO>;
  const viewport = input.viewport ?? EMPTY_DATA.viewport;
  return {
    cards: Array.isArray(input.cards) ? input.cards : [],
    edges: Array.isArray(input.edges) ? input.edges : [],
    viewport: {
      x: Number.isFinite(viewport.x) ? viewport.x : 0,
      y: Number.isFinite(viewport.y) ? viewport.y : 0,
      zoom: Number.isFinite(viewport.zoom) ? Math.min(3, Math.max(0.2, viewport.zoom)) : 1,
    },
  };
}

function canvasDto(row: CanvasRow): CanvasDTO {
  return {
    id: row.id,
    title: row.title,
    data: normalizeData(row.data),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function listCanvases(ctx: RoleContext): Promise<CanvasDTO[]> {
  const rows = await db
    .select()
    .from(canvases)
    .where(eq(canvases.workspaceId, ctx.workspaceId))
    .orderBy(desc(canvases.updatedAt));
  return rows.map(canvasDto);
}

async function requireCanvas(ctx: RoleContext, canvasId: string): Promise<CanvasRow> {
  const [row] = await db
    .select()
    .from(canvases)
    .where(and(eq(canvases.id, canvasId), eq(canvases.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!row) throw new AppError('CANVAS_NOT_FOUND', 'Canvas not found', 404);
  return row;
}

export async function getCanvas(ctx: RoleContext, canvasId: string): Promise<CanvasDTO> {
  return canvasDto(await requireCanvas(ctx, canvasId));
}

export async function createCanvas(
  ctx: RoleContext,
  input: { title: string; data?: Partial<CanvasDataDTO> },
): Promise<CanvasDTO> {
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new AppError('VALIDATION_ERROR', 'Canvas title is required', 422);
  const data = normalizeData({ ...EMPTY_DATA, ...(input.data ?? {}) });
  const [row] = await db
    .insert(canvases)
    .values({
      workspaceId: ctx.workspaceId,
      title,
      data: data as unknown as Record<string, unknown>,
      createdById: ctx.userId,
    })
    .returning();
  return canvasDto(row);
}

export async function updateCanvas(
  ctx: RoleContext,
  canvasId: string,
  input: { title?: string; data?: Partial<CanvasDataDTO> },
): Promise<CanvasDTO> {
  await requireCanvas(ctx, canvasId);
  const [row] = await db
    .update(canvases)
    .set({
      ...(input.title !== undefined ? { title: input.title.trim().slice(0, 120) } : {}),
      ...(input.data !== undefined
        ? { data: normalizeData(input.data) as unknown as Record<string, unknown> }
        : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(canvases.id, canvasId), eq(canvases.workspaceId, ctx.workspaceId)))
    .returning();
  return canvasDto(row);
}

export async function deleteCanvas(ctx: RoleContext, canvasId: string): Promise<void> {
  const deleted = await db
    .delete(canvases)
    .where(and(eq(canvases.id, canvasId), eq(canvases.workspaceId, ctx.workspaceId)))
    .returning({ id: canvases.id });
  if (deleted.length === 0) throw new AppError('CANVAS_NOT_FOUND', 'Canvas not found', 404);
}

/* -------------------------------------------------------------------------- */
/*                               Canvas images                                */
/* -------------------------------------------------------------------------- */

function assetDto(row: typeof canvasAssets.$inferSelect): CanvasAssetDTO {
  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    url: `/api/canvas-assets/${row.id}`,
  };
}

export async function createCanvasAsset(
  ctx: RoleContext,
  input: { fileName: string; mimeType: string; data: Buffer },
): Promise<CanvasAssetDTO> {
  if (!input.data || input.data.length === 0) throw new AppError('FILE_EMPTY', 'File is empty', 422);
  if (input.data.length > MAX_CANVAS_ASSET_BYTES) {
    throw new AppError('FILE_TOO_LARGE', 'Image is larger than the 10 MB limit', 413);
  }
  const mimeType = (input.mimeType || '').toLowerCase().slice(0, 120);
  if (!ALLOWED_CANVAS_IMAGE_TYPES.has(mimeType)) {
    throw new AppError('FILE_TYPE_NOT_ALLOWED', 'Only PNG, JPEG, GIF, WebP and AVIF images are allowed', 415);
  }
  const fileName = sanitizeFileName(input.fileName);
  const storage = getStorage();
  const key = storageKeyFor(ctx.workspaceId, 'canvas', fileName);
  await storage.put(key, input.data, mimeType);
  try {
    const [row] = await db
      .insert(canvasAssets)
      .values({
        workspaceId: ctx.workspaceId,
        fileName,
        storageKey: key,
        mimeType,
        sizeBytes: input.data.length,
      })
      .returning();
    return assetDto(row);
  } catch (error) {
    await storage.delete(key).catch(() => undefined);
    throw error;
  }
}

export async function getCanvasAssetWithContent(
  ctx: RoleContext,
  assetId: string,
): Promise<{ row: typeof canvasAssets.$inferSelect; data: Buffer }> {
  const [row] = await db
    .select()
    .from(canvasAssets)
    .where(and(eq(canvasAssets.id, assetId), eq(canvasAssets.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!row) throw new AppError('ATTACHMENT_NOT_FOUND', 'Image not found', 404);
  const data = await getStorage().get(row.storageKey);
  return { row, data };
}
