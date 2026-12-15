import { fail } from '@/lib/api';
import { getCanvasAssetWithContent } from '@/lib/services/canvases';
import { getDefaultContext } from '@/lib/services/workspace';
import { parseOrThrow, uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const assetId = parseOrThrow(uuidSchema, id);
    const ctx = await getDefaultContext();
    const { row, data } = await getCanvasAssetWithContent(ctx, assetId);
    const inline = INLINE.has(row.mimeType);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': inline ? row.mimeType : 'application/octet-stream',
        'Content-Length': String(data.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="image"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    return fail(error);
  }
}
