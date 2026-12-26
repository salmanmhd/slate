import { readJson, requireUser, respond } from '@/lib/api';
import { listNotifications, markNotifications } from '@/lib/db/notifications';
import { AppError } from '@/lib/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return respond('api/notifications', async () => ({
    notifications: await listNotifications(await requireUser()),
  }));
}

export async function PATCH(request: Request) {
  return respond('api/notifications', async () => {
    const userId = await requireUser();
    const { ids, as } = await readJson(request);
    if (as !== 'read' && as !== 'dismissed') throw new AppError(400, 'Unknown action.');
    const list = ids === 'all' ? ids : Array.isArray(ids) ? ids.slice(0, 200).map(String) : [];
    await markNotifications(userId, list, as);
  });
}
