import { appUrl } from '@/lib/app-url';

export const dynamic = 'force-dynamic';

/** Clerk's publishable key is its frontend address, base64-encoded with a trailing `$`. */
function clerkIssuer(): string | null {
  const encoded = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.split('_')[2];
  if (!encoded) return null;
  return `https://${Buffer.from(encoded, 'base64').toString('utf8').replace(/\$$/, '')}`;
}

/** RFC 9728: tells an MCP client which server signs people in for `/api/mcp`. */
export function GET(request: Request) {
  const issuer = clerkIssuer();
  if (!issuer) return Response.json({ error: 'OAuth is not configured' }, { status: 404 });
  return Response.json(
    {
      resource: `${appUrl(request)}/api/mcp`,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
      scopes_supported: ['profile', 'email'],
    },
    { headers: { 'Access-Control-Allow-Origin': '*' } }
  );
}
