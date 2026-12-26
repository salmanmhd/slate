import { getDb } from '@/lib/mongodb';

let ready: Promise<void> | null = null;

/** Built once per process. */
export function ensureIndexes(): Promise<void> {
  ready ??= (async () => {
    const db = await getDb();
    await Promise.all([
      ...['tasks', 'accountability_logs', 'sessions', 'days'].map((name) =>
        db.collection(name).createIndex({ userId: 1, order: 1 })
      ),
      db.collection('project_tasks').createIndex({ projectId: 1, order: 1 }),
      db.collection('project_tasks').createIndex({ assigneeId: 1, parsedDate: 1 }),
      db.collection('projects').createIndex({ 'members.userId': 1 }),
      db.collection('project_invites').createIndex({ projectId: 1 }),
      db.collection('project_invites').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('notifications').createIndex({ userId: 1, createdAt: -1 }),
      db.collection('notifications').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('api_tokens').createIndex({ userId: 1 }),
    ]);
  })().catch((err) => {
    // A failed build must not wedge the process into never trying again.
    ready = null;
    throw err;
  });
  return ready;
}
