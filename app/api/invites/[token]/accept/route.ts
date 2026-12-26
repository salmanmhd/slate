import { requireUser, respond } from '@/lib/api';
import { acceptInvite } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_request: Request, ctx: RouteContext<'/api/invites/[token]/accept'>) {
  return respond('api/invites/accept', async () => {
    const userId = await requireUser();
    return { projectId: await acceptInvite(userId, (await ctx.params).token) };
  });
}
