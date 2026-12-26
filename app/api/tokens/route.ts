import { readJson, requireUser, respond } from '@/lib/api';
import { createToken, listTokens, revokeToken } from '@/lib/db/tokens';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return respond('api/tokens', async () => ({ tokens: await listTokens(await requireUser()) }));
}

export async function POST(request: Request) {
  return respond('api/tokens', async () => {
    const userId = await requireUser();
    const { name, scope } = await readJson(request);
    return createToken(userId, { name, scope });
  });
}

export async function DELETE(request: Request) {
  return respond('api/tokens', async () => {
    const userId = await requireUser();
    await revokeToken(userId, String((await readJson(request)).id));
  });
}
