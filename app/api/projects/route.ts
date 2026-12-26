import { readJson, requireUser, respond } from '@/lib/api';
import { createProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return respond('api/projects', async () => {
    const userId = await requireUser();
    const { name, description } = await readJson(request);
    return { project: await createProject(userId, { name, description }) };
  });
}
