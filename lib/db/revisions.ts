import { createHash } from 'node:crypto';
import { getDb } from '@/lib/mongodb';

/**
 * A counter per account and per project, bumped on every write. Clients poll
 * with the token they last saw; only when it differs is anything loaded, so
 * keeping an open tab fresh costs two tiny reads.
 */
interface RevisionDoc {
  _id: string;
  n: number;
}

const revisions = async () => (await getDb()).collection<RevisionDoc>('revisions');

export const userKey = (userId: string) => `u:${userId}`;
export const projectKey = (projectId: string) => `p:${projectId}`;

export async function bump(keys: Iterable<string>): Promise<void> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return;
  await (
    await revisions()
  ).bulkWrite(
    unique.map((_id) => ({ updateOne: { filter: { _id }, update: { $inc: { n: 1 } }, upsert: true } })),
    { ordered: false }
  );
}

export async function revisionToken(userId: string, projectIds: string[]): Promise<string> {
  // The keys themselves are part of the token, so joining or leaving a project
  // changes it even when no counter moved.
  const keys = [userKey(userId), ...projectIds.map(projectKey).sort()];
  const docs = await (await revisions()).find({ _id: { $in: keys } }).toArray();
  const counts = new Map(docs.map((d) => [d._id, d.n]));
  return createHash('sha256')
    .update(keys.map((k) => `${k}=${counts.get(k) ?? 0}`).join('|'))
    .digest('base64url')
    .slice(0, 22);
}
