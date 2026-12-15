import { handleApi, ok } from '@/lib/api';
import { searchNotes } from '@/lib/services/notes';
import { getDefaultContext } from '@/lib/services/workspace';
import { parseOrThrow, uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleApi(async () => {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').slice(0, 200);
    const tagParam = url.searchParams.get('tagId');
    const folderParam = url.searchParams.get('folderId');
    const limitParam = Number(url.searchParams.get('limit') ?? 60);
    const tagId = tagParam ? parseOrThrow(uuidSchema, tagParam) : undefined;
    const folderId = folderParam ? parseOrThrow(uuidSchema, folderParam) : undefined;
    const ctx = await getDefaultContext();
    const started = performance.now();
    const notes = await searchNotes(ctx, {
      query: q,
      tagId,
      folderId,
      limit: Number.isFinite(limitParam) ? limitParam : 60,
    });
    return ok({ notes, tookMs: Math.round((performance.now() - started) * 10) / 10 });
  });
}
