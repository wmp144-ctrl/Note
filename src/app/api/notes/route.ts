import { handleApi, ok, readJson } from '@/lib/api';
import { AppError } from '@/lib/errors';
import { createNote, searchNotes } from '@/lib/services/notes';
import { getDefaultContext } from '@/lib/services/workspace';
import { createNoteSchema, parseOrThrow, uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleApi(async () => {
    const url = new URL(request.url);
    const query = (url.searchParams.get('q') ?? '').slice(0, 200);
    const tagParam = url.searchParams.get('tagId');
    const folderParam = url.searchParams.get('folderId');
    const limitParam = Number(url.searchParams.get('limit') ?? 60);
    const tagId = tagParam ? parseOrThrow(uuidSchema, tagParam) : undefined;
    const folderId = folderParam ? parseOrThrow(uuidSchema, folderParam) : undefined;
    const ctx = await getDefaultContext();
    const results = await searchNotes(ctx, {
      query,
      tagId,
      folderId,
      limit: Number.isFinite(limitParam) ? limitParam : 60,
    });
    return ok({ notes: results });
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    const ctx = await getDefaultContext();
    const input = parseOrThrow(createNoteSchema, await readJson(request));
    try {
      const note = await createNote(ctx, input);
      return ok({ note }, 201);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw error;
    }
  });
}
