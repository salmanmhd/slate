import type { AccountabilityLog, DayRecord, PomodoroSession, SubTask, Task } from '@/types/matrix';

/**
 * How several writers share one task list.
 *
 * A browser tab, a second device, a teammate and an AI assistant can all change
 * the same account. So a client never sends "here is everything, make it so" —
 * that would erase whatever it had not heard about yet. It remembers the last
 * state the server confirmed (`base`), sends only what differs from it, and
 * folds incoming state in around its own unsent edits.
 *
 * Pure functions, shared by the browser and the server.
 */

/** Everything the server keeps that the client edits. */
export interface SyncState {
  tasks: Task[];
  logs: AccountabilityLog[];
  sessions: PomodoroSession[];
  days: DayRecord[];
}

export const EMPTY_STATE: SyncState = { tasks: [], logs: [], sessions: [], days: [] };

/** Changed fields only. `null` clears a field. */
export type TaskPatch = { [K in keyof Task]?: Task[K] | null };

export interface TaskUpdate {
  id: string;
  set: TaskPatch;
  /** Steps as this client last saw them, so two people editing steps both win. */
  subtasksBase?: SubTask[];
}

export interface ListDelta<T> {
  upsert: T[];
  remove: string[];
}

export interface StateDelta {
  tasks: {
    create: Task[];
    update: TaskUpdate[];
    remove: string[];
    /** Every task id in display order. Sent only when something was reordered. */
    order?: string[];
  };
  logs: ListDelta<AccountabilityLog>;
  sessions: ListDelta<PomodoroSession>;
  days: ListDelta<DayRecord>;
}

/** Structural equality in which a missing key and `undefined` are the same. */
export function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  if (Array.isArray(a) && a.length !== (b as unknown as unknown[]).length) return false;
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (!isEqual(x[key], y[key])) return false;
  }
  return true;
}

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));

/** True when the ids both lists share appear in a different sequence. */
function reordered(base: { id: string }[], next: { id: string }[]): boolean {
  const baseIds = new Set(base.map((i) => i.id));
  const nextIds = new Set(next.map((i) => i.id));
  const a = base.filter((i) => nextIds.has(i.id));
  const b = next.filter((i) => baseIds.has(i.id));
  return a.some((item, i) => item.id !== b[i].id);
}

/** `remote`, with every field `local` changed since `base` laid on top. */
function mergeFields<T extends object>(base: T, local: T, remote: T): T {
  const out = { ...remote } as Record<string, unknown>;
  const b = base as Record<string, unknown>;
  const l = local as Record<string, unknown>;
  for (const key of new Set([...Object.keys(b), ...Object.keys(l)])) {
    if (isEqual(b[key], l[key])) continue;
    if (l[key] === undefined) delete out[key];
    else out[key] = l[key];
  }
  return out as T;
}

/**
 * Three-way merge of a list. A deletion on either side wins over an edit on the
 * other: bringing back something a person removed is the more surprising result.
 */
export function mergeLists<T extends { id: string }>(
  base: T[],
  local: T[],
  remote: T[],
  options: { newItems: 'first' | 'last'; mergeItem?: (base: T, local: T, remote: T) => T }
): T[] {
  const mergeItem = options.mergeItem ?? mergeFields;
  const baseMap = byId(base);
  const localMap = byId(local);
  const remoteIds = new Set(remote.map((i) => i.id));

  const merged: T[] = [];
  for (const theirs of remote) {
    const was = baseMap.get(theirs.id);
    const mine = localMap.get(theirs.id);
    if (!mine) {
      if (!was) merged.push(theirs); // new on their side
      continue; // otherwise deleted here
    }
    merged.push(was ? mergeItem(was, mine, theirs) : theirs);
  }
  const created = local.filter((i) => !remoteIds.has(i.id) && !baseMap.has(i.id));

  let result = options.newItems === 'first' ? [...created, ...merged] : [...merged, ...created];

  if (reordered(base, local)) {
    // This side's arrangement is newer. Items it has never seen keep to the edge.
    const rank = new Map(local.map((i, index) => [i.id, index]));
    const unseen = options.newItems === 'first' ? -1 : local.length;
    result = result
      .map((item, index) => ({ item, index }))
      .sort((a, b) => (rank.get(a.item.id) ?? unseen) - (rank.get(b.item.id) ?? unseen) || a.index - b.index)
      .map(({ item }) => item);
  }
  return result;
}

export const mergeSubtasks = (base: SubTask[], local: SubTask[], remote: SubTask[]) =>
  mergeLists(base, local, remote, { newItems: 'last' });

const mergeTask = (base: Task, local: Task, remote: Task): Task => {
  const merged = mergeFields(base, local, remote);
  if (!isEqual(base.subtasks, local.subtasks)) {
    merged.subtasks = mergeSubtasks(base.subtasks ?? [], local.subtasks ?? [], remote.subtasks ?? []);
  }
  return merged;
};

export function mergeState(base: SyncState, local: SyncState, remote: SyncState): SyncState {
  return {
    tasks: mergeLists(base.tasks, local.tasks, remote.tasks, { newItems: 'first', mergeItem: mergeTask }),
    logs: mergeLists(base.logs, local.logs, remote.logs, { newItems: 'first' }),
    sessions: mergeLists(base.sessions, local.sessions, remote.sessions, { newItems: 'first' }),
    days: mergeLists(base.days, local.days, remote.days, { newItems: 'first' }),
  };
}

function diffTask(base: Task, next: Task): TaskUpdate | null {
  const set: Record<string, unknown> = {};
  const b = base as unknown as Record<string, unknown>;
  const n = next as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(b), ...Object.keys(n)])) {
    if (!isEqual(b[key], n[key])) set[key] = n[key] ?? null;
  }
  if (Object.keys(set).length === 0) return null;
  return {
    id: next.id,
    set: set as TaskPatch,
    ...(set.subtasks ? { subtasksBase: base.subtasks ?? [] } : {}),
  };
}

function diffList<T extends { id: string }>(base: T[], next: T[]): ListDelta<T> {
  const baseMap = byId(base);
  const nextIds = new Set(next.map((i) => i.id));
  return {
    upsert: next.filter((i) => !isEqual(baseMap.get(i.id), i)),
    remove: base.filter((i) => !nextIds.has(i.id)).map((i) => i.id),
  };
}

/** What the server has not been told yet, or null when there is nothing. */
export function diffState(base: SyncState, next: SyncState): StateDelta | null {
  const baseTasks = byId(base.tasks);
  const nextIds = new Set(next.tasks.map((t) => t.id));
  const delta: StateDelta = {
    tasks: {
      create: next.tasks.filter((t) => !baseTasks.has(t.id)),
      update: next.tasks.flatMap((t) => {
        const was = baseTasks.get(t.id);
        return (was && diffTask(was, t)) || [];
      }),
      remove: base.tasks.filter((t) => !nextIds.has(t.id)).map((t) => t.id),
      ...(reordered(base.tasks, next.tasks) ? { order: next.tasks.map((t) => t.id) } : {}),
    },
    logs: diffList(base.logs, next.logs),
    sessions: diffList(base.sessions, next.sessions),
    days: diffList(base.days, next.days),
  };
  const { tasks, logs, sessions, days } = delta;
  const empty =
    !tasks.create.length &&
    !tasks.update.length &&
    !tasks.remove.length &&
    !tasks.order &&
    [logs, sessions, days].every((l) => !l.upsert.length && !l.remove.length);
  return empty ? null : delta;
}

/**
 * Whether a task belongs on *your* pages (Focus, Decide, plans, digests).
 * A project's tasks stay on the project until one is assigned to you — a shared
 * list of forty things must not become forty things in your Focus.
 */
export const isMine = (task: Task, userId: string | null): boolean =>
  !task.projectId || task.assigneeId === userId;
