import { readJson, requireUser, respond } from '@/lib/api';
import { listProjects } from '@/lib/db/projects';
import { revisionToken } from '@/lib/db/revisions';
import { applyDelta, loadUserState, sanitizeDelta } from '@/lib/db/user-data';
import { AppError } from '@/lib/errors';

/** The Mongo driver is a Node library — it cannot run on the edge runtime. */
export const runtime = 'nodejs';
/** Per-user data behind a session cookie; nothing here is ever cacheable. */
export const dynamic = 'force-dynamic';

/** Well above a realistic change, well below anything that could hurt Mongo. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/**
 * `?rev=` is the token from the last load. When nothing has changed since, the
 * answer is just that, which is what makes polling this cheap.
 */
export async function GET(request: Request) {
  return respond('api/state', async () => {
    const userId = await requireUser();
    const projects = await listProjects(userId);
    // Read before the data: a write landing in between makes the token look old
    // and costs one extra load, instead of being missed.
    const rev = await revisionToken(userId, projects.map((p) => p.id));
    if (new URL(request.url).searchParams.get('rev') === rev) return { rev, unchanged: true };
    return { rev, ...(await loadUserState(userId, projects)) };
  });
}

/**
 * Applies what the client changed, and only that. This account has other
 * writers — teammates, other devices, an AI assistant — so a client is never
 * taken to know the full picture.
 */
async function writeState(request: Request) {
  return respond('api/state', async () => {
    const userId = await requireUser();
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
      throw new AppError(400, 'Payload too large');
    }
    return applyDelta(userId, sanitizeDelta(await readJson(request)));
  });
}

export const PUT = writeState;
/** `navigator.sendBeacon` can only issue POSTs — this is the unload-time path. */
export const POST = writeState;
