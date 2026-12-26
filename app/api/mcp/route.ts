import { auth } from '@clerk/nextjs/server';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { appUrl } from '@/lib/app-url';
import { TOKEN_PREFIX, verifyToken } from '@/lib/db/tokens';
import { createSlateMcpServer } from '@/lib/mcp/server';
import type { ApiToken } from '@/types/matrix';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Two ways in: a token made in the app, for clients that let you set a header
 * (Claude Code, Cursor), and OAuth through Clerk, for ones that sign you in
 * themselves (claude.ai). A browser session cookie is deliberately not one of
 * them, so no web page can drive this endpoint on someone's behalf.
 */
async function authenticate(request: Request): Promise<{ userId: string; scope: ApiToken['scope'] } | null> {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!bearer) return null;
  if (bearer.startsWith(TOKEN_PREFIX)) return verifyToken(bearer);

  const { userId } = await auth({ acceptsToken: 'oauth_token' });
  return userId ? { userId, scope: 'write' } : null;
}

async function handle(request: Request): Promise<Response> {
  const baseUrl = appUrl(request);
  const who = await authenticate(request);
  if (!who) {
    return Response.json(
      { error: 'Unauthorized' },
      {
        status: 401,
        // Points clients that speak OAuth at where to sign in.
        headers: {
          'WWW-Authenticate': `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/api/mcp"`,
        },
      }
    );
  }
  return createMcpHandler(() => createSlateMcpServer({ ...who, baseUrl })).fetch(request);
}

export { handle as GET, handle as POST, handle as DELETE };
