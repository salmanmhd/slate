import type { Collection, Filter } from 'mongodb';
import { getDb } from '@/lib/mongodb';
import { isEqual, mergeSubtasks, type StateDelta, type TaskUpdate } from '@/lib/merge';
import { formatDateInAppZone } from '@/lib/app-time';
import type { Project, Task } from '@/types/matrix';
import { notify, type NewNotification } from './notifications';
import { canEdit, listProjects } from './projects';
import { bump, projectKey, userKey } from './revisions';
import { LIMITS, sanitizeTask } from './user-data';

/**
 * Every task write — from the app or from an AI assistant — goes through here,
 * so the rules about who may change what exist exactly once.
 *
 * Private tasks live in `tasks`, keyed `userId:taskId`. Shared ones live in
 * `project_tasks`, keyed `projectId:taskId`. Putting the scope in the key means
 * a made-up task id can never land on a row in someone else's space.
 */
interface TaskDoc extends Task {
  _id: string;
  userId?: string;
  order: number;
  /** Bumped on each write; a write only lands on the version it was based on. */
  v?: number;
}

const own = async () => (await getDb()).collection<TaskDoc>('tasks');
const shared = async () => (await getDb()).collection<TaskDoc>('project_tasks');

const docIdFor = (userId: string, task: Pick<Task, 'id' | 'projectId'>) =>
  `${task.projectId ?? userId}:${task.id}`;

function toTask(doc: TaskDoc): Task {
  const task: Partial<TaskDoc> = { ...doc };
  delete task._id;
  delete task.userId;
  delete task.order;
  delete task.v;
  return task as Task;
}

const collectionFor = (task: Pick<Task, 'projectId'>): Promise<Collection<TaskDoc>> =>
  task.projectId ? shared() : own();

async function findDocs(userId: string, projects: Project[], filter: Filter<TaskDoc>): Promise<TaskDoc[]> {
  const [mine, team] = await Promise.all([
    (await own()).find({ ...filter, userId }).toArray(),
    projects.length
      ? (await shared()).find({ ...filter, projectId: { $in: projects.map((p) => p.id) } }).toArray()
      : [],
  ]);
  return [...mine, ...team];
}

export async function loadTasks(userId: string, projects: Project[]): Promise<Task[]> {
  const docs = await findDocs(userId, projects, {});
  return docs.sort((a, b) => a.order - b.order).map(toTask);
}

/** Collects what a batch of writes touched, then tells everyone once. */
class Effects {
  readonly keys = new Set<string>();
  readonly notifications: NewNotification[] = [];

  constructor(
    readonly userId: string,
    readonly projects: Map<string, Project>
  ) {}

  project(task: Pick<Task, 'projectId'>): Project | undefined {
    return task.projectId ? this.projects.get(task.projectId) : undefined;
  }

  canWrite(task: Pick<Task, 'projectId'>): boolean {
    return !task.projectId || canEdit(this.project(task), this.userId);
  }

  touch(task: Pick<Task, 'projectId'>) {
    this.keys.add(task.projectId ? projectKey(task.projectId) : userKey(this.userId));
  }

  /** An assignee has to be able to finish the task; a private one has none. */
  settleAssignee(task: Task): Task {
    const valid = !!task.assigneeId && canEdit(this.project(task), task.assigneeId);
    return valid ? task : { ...task, assigneeId: undefined };
  }

  /** People hear about changes others make to work that concerns them, never their own. */
  announce(before: Task | null, after: Task) {
    const project = this.project(after);
    if (!project) return;
    const actor = project.members.find((m) => m.userId === this.userId)?.name ?? 'Someone';
    const tell = (userId: string | undefined, item: Pick<NewNotification, 'kind' | 'title'>) => {
      if (!userId || userId === this.userId) return;
      if (!project.members.some((m) => m.userId === userId)) return;
      this.notifications.push({ userId, ...item, body: after.content, taskId: after.id, projectId: project.id });
    };

    const handedOver = after.assigneeId !== before?.assigneeId;
    if (handedOver && after.completionState === 'pending') {
      tell(after.assigneeId, { kind: 'task_assigned', title: `${actor} assigned you a task in ${project.name}` });
    }
    if (!before) return;
    if (after.completionState === 'completed' && before.completionState !== 'completed') {
      tell(after.createdBy, { kind: 'task_completed', title: `${actor} finished a task in ${project.name}` });
    }
    if (!handedOver && after.parsedDate !== before.parsedDate) {
      tell(after.assigneeId, {
        kind: 'deadline_changed',
        title: after.parsedDate
          ? `${actor} moved a deadline to ${formatDateInAppZone(after.parsedDate)}`
          : `${actor} removed a deadline`,
      });
    }
  }

  async flush() {
    await bump(this.keys);
    await notify(this.notifications);
  }
}

async function begin(userId: string): Promise<Effects> {
  const projects = await listProjects(userId);
  return new Effects(userId, new Map(projects.map((p) => [p.id, p])));
}

/** Runs `fn` over `items` a few at a time, so a big import cannot flood the pool. */
async function inChunks<T, R>(items: T[], fn: (item: T) => Promise<R>, size = 20): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

async function insertNew(fx: Effects, tasks: Task[]): Promise<Task[]> {
  const byScope = Map.groupBy(tasks, (t) => t.projectId);
  const inserted = new Map<string, Task>();

  for (const [projectId, group] of byScope) {
    const col = await collectionFor({ projectId });
    const scope: Filter<TaskDoc> = projectId ? { projectId } : { userId: fx.userId };
    const [count, first] = await Promise.all([
      col.countDocuments(scope),
      col.find(scope).sort({ order: 1 }).limit(1).next(),
    ]);
    const room = group.slice(0, Math.max(0, LIMITS.tasks - count));
    if (room.length === 0) continue;

    // New tasks go on top, in the order they were given.
    const start = Math.min(first?.order ?? 0, 0) - room.length;
    const ready = room.map((t) => ({ ...fx.settleAssignee(t), createdBy: fx.userId }));
    await col.bulkWrite(
      ready.map((task, i) => {
        const _id = docIdFor(fx.userId, task);
        // An upsert, so the same request arriving twice adds one task, not an error.
        return {
          updateOne: {
            filter: { _id },
            update: {
              $setOnInsert: {
                ...(projectId ? {} : { userId: fx.userId }),
                order: start + i,
                v: 1,
                ...task,
              },
            },
            upsert: true,
          },
        };
      }),
      { ordered: false }
    );
    fx.touch({ projectId });
    ready.forEach((task) => fx.announce(null, task));
    ready.forEach((task) => inserted.set(task.id, task));
  }
  // In the order asked for, so a caller can match answers to requests.
  return tasks.flatMap((t) => inserted.get(t.id) ?? []);
}

type PatchResult = Task | 'missing' | 'forbidden';

async function patchOne(fx: Effects, update: TaskUpdate, loaded?: TaskDoc): Promise<PatchResult> {
  const projects = [...fx.projects.values()];
  let doc = loaded;

  for (let attempt = 0; attempt < 5; attempt++) {
    doc ??= (await findDocs(fx.userId, projects, { id: update.id }))[0];
    if (!doc) return 'missing';
    const before = toTask(doc);
    if (!fx.canWrite(before)) return 'forbidden';

    const clean = sanitizeTask({ ...before, ...update.set, id: before.id, createdAt: before.createdAt });
    if (!clean) return 'missing';
    if (update.set.subtasks && update.subtasksBase) {
      clean.subtasks = mergeSubtasks(
        update.subtasksBase,
        clean.subtasks ?? [],
        before.subtasks ?? []
      ).slice(0, LIMITS.subtasks);
    }
    const after = fx.settleAssignee({ ...clean, createdBy: before.createdBy });
    if (!fx.canWrite(after)) return 'forbidden';
    if (isEqual(before, after)) return after;

    const next = {
      ...(after.projectId ? {} : { userId: fx.userId }),
      order: doc.order,
      v: (doc.v ?? 0) + 1,
      ...after,
    };
    // `null` also matches rows written before versions existed.
    const unchanged = { _id: doc._id, v: (doc.v ?? null) as number };
    const from = await collectionFor(before);

    if (before.projectId === after.projectId) {
      const res = await from.replaceOne(unchanged, next);
      if (res.matchedCount === 0) {
        doc = undefined; // someone else got there first: merge onto their version
        continue;
      }
    } else {
      // Written to its new home before it leaves the old one, so a crash in
      // between leaves a copy rather than nothing.
      const to = await collectionFor(after);
      const newId = docIdFor(fx.userId, after);
      await to.replaceOne({ _id: newId }, next, { upsert: true });
      const res = await from.deleteOne(unchanged);
      if (res.deletedCount === 0) {
        await to.deleteOne({ _id: newId });
        doc = undefined;
        continue;
      }
      fx.touch(before);
    }
    fx.touch(after);
    fx.announce(before, after);
    return after;
  }
  throw new Error(`Task ${update.id} kept changing while being saved`);
}

async function patchAll(fx: Effects, updates: TaskUpdate[]): Promise<PatchResult[]> {
  if (updates.length === 0) return [];
  const docs = await findDocs(fx.userId, [...fx.projects.values()], { id: { $in: updates.map((u) => u.id) } });
  const loaded = new Map(docs.map((d) => [d.id, d]));
  return inChunks(updates, async (u) => {
    const doc = loaded.get(u.id);
    return doc ? patchOne(fx, u, doc) : 'missing';
  });
}

/** Adds tasks. Ones that already exist are brought up to date instead. */
async function createAll(fx: Effects, tasks: Task[]): Promise<{ created: Task[]; rejected: boolean }> {
  if (tasks.length === 0) return { created: [], rejected: false };
  const existing = new Set(
    (await findDocs(fx.userId, [...fx.projects.values()], { id: { $in: tasks.map((t) => t.id) } })).map((d) => d.id)
  );
  const fresh = tasks.filter((t) => !existing.has(t.id));
  const allowed = fresh.filter((t) => fx.canWrite(t));
  const [created] = await Promise.all([
    insertNew(fx, allowed),
    patchAll(
      fx,
      tasks
        .filter((t) => existing.has(t.id))
        // "Create" with no project only means it did not know of one.
        .map(({ projectId, assigneeId, ...set }) => ({
          id: set.id,
          set: { ...set, ...(projectId ? { projectId, assigneeId } : {}) },
        }))
    ),
  ]);
  return { created, rejected: created.length < fresh.length };
}

async function removeAll(fx: Effects, ids: string[]): Promise<{ removed: Task[]; rejected: boolean }> {
  if (ids.length === 0) return { removed: [], rejected: false };
  const docs = await findDocs(fx.userId, [...fx.projects.values()], { id: { $in: ids } });
  const allowed = docs.filter((d) => fx.canWrite(d));
  for (const [isShared, group] of Map.groupBy(allowed, (d) => !!d.projectId)) {
    await (isShared ? await shared() : await own()).deleteMany({ _id: { $in: group.map((d) => d._id) } });
  }
  allowed.forEach((d) => fx.touch(d));
  return { removed: allowed.map(toTask), rejected: allowed.length < docs.length };
}

/** Stores a display order. Rows already in place are left alone. */
async function orderAll(fx: Effects, ids: string[]): Promise<void> {
  const docs = await findDocs(fx.userId, [...fx.projects.values()], { id: { $in: ids } });
  const rank = new Map(ids.map((id, i) => [id, i]));
  const moved = docs.filter((d) => fx.canWrite(d) && d.order !== rank.get(d.id));
  for (const [isShared, group] of Map.groupBy(moved, (d) => !!d.projectId)) {
    await (isShared ? await shared() : await own()).bulkWrite(
      group.map((d) => ({
        updateOne: { filter: { _id: d._id }, update: { $set: { order: rank.get(d.id) as number } } },
      })),
      { ordered: false }
    );
  }
  moved.forEach((d) => fx.touch(d));
}

/* ------------------------------------------------------------------ *
 * Entry points
 * ------------------------------------------------------------------ */

export async function applyTaskDelta(
  userId: string,
  delta: StateDelta['tasks']
): Promise<{ rejected: boolean }> {
  const { create, update, remove, order } = delta;
  if (!create.length && !update.length && !remove.length && !order?.length) return { rejected: false };

  const fx = await begin(userId);
  try {
    const created = await createAll(fx, create);
    const patched = await patchAll(fx, update);
    const removed = await removeAll(fx, remove);
    if (order?.length) await orderAll(fx, order);
    return {
      rejected: created.rejected || removed.rejected || patched.some((r) => typeof r === 'string'),
    };
  } finally {
    // Whatever did land must still be announced if a later step failed.
    await fx.flush();
  }
}

export async function createTasks(userId: string, tasks: Task[]): Promise<Task[]> {
  const fx = await begin(userId);
  try {
    return (await createAll(fx, tasks)).created;
  } finally {
    await fx.flush();
  }
}

export async function patchTasks(userId: string, updates: TaskUpdate[]): Promise<PatchResult[]> {
  const fx = await begin(userId);
  try {
    return await patchAll(fx, updates);
  } finally {
    await fx.flush();
  }
}

export async function removeTasks(userId: string, ids: string[]): Promise<Task[]> {
  const fx = await begin(userId);
  try {
    return (await removeAll(fx, ids)).removed;
  } finally {
    await fx.flush();
  }
}

export async function orderTasks(userId: string, ids: string[]): Promise<void> {
  const fx = await begin(userId);
  try {
    await orderAll(fx, ids);
  } finally {
    await fx.flush();
  }
}
