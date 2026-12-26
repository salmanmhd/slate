import { readJson, requireUser, respond } from '@/lib/api';
import { deleteProject, updateProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, ctx: RouteContext<'/api/projects/[id]'>) {
  return respond('api/projects', async () => {
    const userId = await requireUser();
    const { name, description } = await readJson(request);
    await updateProject(userId, (await ctx.params).id, { name, description });
  });
}

export async function DELETE(_request: Request, ctx: RouteContext<'/api/projects/[id]'>) {
  return respond('api/projects', async () => {
    await deleteProject(await requireUser(), (await ctx.params).id);
  });
}
