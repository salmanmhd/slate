import { appUrl } from '@/lib/app-url';
import { readJson, requireUser, respond } from '@/lib/api';
import { createInvite, listInvites, revokeInvite } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/projects/[id]/invites'>;

export async function GET(_request: Request, ctx: Ctx) {
  return respond('api/invites', async () => ({
    invites: await listInvites(await requireUser(), (await ctx.params).id),
  }));
}

export async function POST(request: Request, ctx: Ctx) {
  return respond('api/invites', async () => {
    const userId = await requireUser();
    const { role, email } = await readJson(request);
    return createInvite(userId, (await ctx.params).id, { role, email }, appUrl(request));
  });
}

export async function DELETE(request: Request, ctx: Ctx) {
  return respond('api/invites', async () => {
    const userId = await requireUser();
    const { token } = await readJson(request);
    await revokeInvite(userId, (await ctx.params).id, String(token));
  });
}
