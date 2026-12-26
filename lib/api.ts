import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { AppError } from '@/lib/errors';

/** Signed-in user id, or a 401. Each route guards itself; see proxy.ts. */
export async function requireUser(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new AppError(401, 'Unauthorized');
  return userId;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError(400, 'Invalid JSON body');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new AppError(400, 'Invalid JSON body');
  }
  return body as Record<string, unknown>;
}

/** Runs a route body, turning failures into JSON without leaking internals. */
export async function respond(label: string, fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json((await fn()) ?? { ok: true });
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error(`[${label}] failed:`, err);
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 });
  }
}
