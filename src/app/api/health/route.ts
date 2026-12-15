import { sql } from 'drizzle-orm';
import { handleApi, ok } from '@/lib/api';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handleApi(async () => {
    await db.execute(sql`select 1`);
    return ok({ ok: true, database: 'up', time: new Date().toISOString() });
  });
}
