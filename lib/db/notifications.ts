import { randomUUID } from 'node:crypto';
import { MongoBulkWriteError } from 'mongodb';
import { getDb } from '@/lib/mongodb';
import type { AppNotification, Task } from '@/types/matrix';

const DAY_MS = 24 * 3600_000;
/** The list drains itself, so it never becomes another inbox to clear. */
const KEEP_MS = 7 * DAY_MS;
const DUE_SOON_MS = 15 * 60_000;
/**
 * How late a deadline may be and still be announced. Must stay below KEEP_MS:
 * an expired notification no longer blocks its duplicate.
 */
const OVERDUE_WINDOW_MS = 3 * DAY_MS;

interface NotificationDoc extends Omit<AppNotification, 'id'> {
  _id: string;
  userId: string;
  dismissedAt?: string;
  expireAt: Date;
}

export interface NewNotification extends Omit<AppNotification, 'id' | 'createdAt' | 'readAt'> {
  userId: string;
  /** Two notifications with the same key are the same event, delivered once. */
  dedupeKey?: string;
}

const collection = async () => (await getDb()).collection<NotificationDoc>('notifications');

export async function notify(items: NewNotification[]): Promise<void> {
  if (items.length === 0) return;
  const now = Date.now();
  const docs = items.map(({ dedupeKey, ...item }) => ({
    _id: `${item.userId}:${dedupeKey ?? randomUUID()}`,
    ...item,
    createdAt: new Date(now).toISOString(),
    expireAt: new Date(now + KEEP_MS),
  }));
  try {
    await (await collection()).insertMany(docs, { ordered: false });
  } catch (err) {
    // Already announced — that is the dedupe key doing its job.
    if (!(err instanceof MongoBulkWriteError && err.code === 11000)) throw err;
  }
}

/**
 * Deadlines pass without anyone writing anything, so they are checked when the
 * list is read. Rescheduling changes the key, which lets the new date fire.
 */
async function announceDeadlines(userId: string): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  const due = {
    completionState: 'pending' as const,
    status: { $ne: 'eliminate' as const },
    parsedDate: {
      $gte: new Date(now - OVERDUE_WINDOW_MS).toISOString(),
      $lte: new Date(now + DUE_SOON_MS).toISOString(),
    },
  };
  const [own, assigned] = await Promise.all([
    db.collection<Task & { userId: string }>('tasks').find({ userId, ...due }).limit(100).toArray(),
    db.collection<Task>('project_tasks').find({ assigneeId: userId, ...due }).limit(100).toArray(),
  ]);

  await notify(
    [...own, ...assigned].map((t) => {
      const late = new Date(t.parsedDate as string).getTime() < now;
      return {
        userId,
        kind: late ? ('task_overdue' as const) : ('task_due_soon' as const),
        title: late ? 'Overdue' : 'Due soon',
        body: t.content,
        taskId: t.id,
        projectId: t.projectId,
        dedupeKey: `${late ? 'overdue' : 'due'}:${t.id}:${t.parsedDate}`,
      };
    })
  );
}

export async function listNotifications(userId: string, unreadOnly = false): Promise<AppNotification[]> {
  await announceDeadlines(userId);
  const docs = await (await collection())
    .find({
      userId,
      dismissedAt: { $exists: false },
      ...(unreadOnly ? { readAt: { $exists: false } } : {}),
    })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray();
  return docs.map((d) => ({
    id: d._id.slice(userId.length + 1),
    kind: d.kind,
    title: d.title,
    body: d.body,
    createdAt: d.createdAt,
    readAt: d.readAt,
    taskId: d.taskId,
    projectId: d.projectId,
    href: d.href,
  }));
}

/** Dismissed rows are kept until they expire, or a deadline would re-announce itself. */
export async function markNotifications(
  userId: string,
  ids: string[] | 'all',
  as: 'read' | 'dismissed'
): Promise<number> {
  const field = as === 'read' ? 'readAt' : 'dismissedAt';
  const res = await (await collection()).updateMany(
    {
      userId,
      [field]: { $exists: false },
      ...(ids === 'all' ? {} : { _id: { $in: ids.map((id) => `${userId}:${id}`) } }),
    },
    { $set: { [field]: new Date().toISOString() } }
  );
  return res.modifiedCount;
}
