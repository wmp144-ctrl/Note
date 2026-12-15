import { AppShell } from '@/components/app/AppShell';
import { getDefaultContext, getWorkspaceSnapshot } from '@/lib/services/workspace';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const ctx = await getDefaultContext();
  const snapshot = await getWorkspaceSnapshot(ctx);
  return <AppShell initialData={snapshot} />;
}
