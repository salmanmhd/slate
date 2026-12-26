import { readJson, requireUser, respond } from '@/lib/api';
import { removeMember, setMemberRole } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/projects/[id]/members/[userId]'>;

export async function PATCH(request: Request, ctx: Ctx) {
  return respond('api/members', async () => {
    const actor = await requireUser();
    const { id, userId } = await ctx.params;
    await setMemberRole(actor, id, userId, (await readJson(request)).role);
  });
}

/** Removes someone, or leaves when the id is your own. */
export async function DELETE(_request: Request, ctx: Ctx) {
  return respond('api/members', async () => {
    const actor = await requireUser();
    const { id, userId } = await ctx.params;
    await removeMember(actor, id, userId);
  });
}
