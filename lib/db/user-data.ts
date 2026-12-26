import { getDb } from '@/lib/mongodb';
import { ensureIndexes } from './indexes';
import { listProjects } from './projects';
import { bump, userKey } from './revisions';
import { applyTaskDelta, loadTasks } from './tasks';
import type { StateDelta, SyncState, TaskPatch, TaskUpdate } from '@/lib/merge';
import type {
  AccountabilityLog,
  BlockerCategory,
  CompletionState,
  DayRecord,
  MissReason,
  PomodoroSession,
  Priority,
  Project,
  SubTask,
  Task,
  TaskCategory,
  TaskStatus,
} from '@/types/matrix';

/** What the app loads: your own data, plus the tasks of every project you are in. */
export interface UserState extends SyncState {
  projects: Project[];
}

/**
 * Upper bounds, enforced on write. They exist so a malformed or hostile client
 * cannot push an unbounded payload into the cluster — they sit far above what
 * real use produces.
 */
export const LIMITS = { tasks: 5000, logs: 5000, sessions: 20000, days: 3000, subtasks: 200, text: 20000, id: 200 };

/* ------------------------------------------------------------------ *
 * Validation — the API body is untrusted, so each field is picked
 * explicitly by name and type. Anything unrecognised is dropped rather
 * than persisted.
 * ------------------------------------------------------------------ */

const TASK_STATUSES: TaskStatus[] = ['inbox', 'do_first', 'schedule', 'delegate', 'eliminate'];
const COMPLETION_STATES: CompletionState[] = ['pending', 'completed', 'failed'];
const PRIORITIES: Priority[] = ['high', 'normal', 'low'];
const TASK_CATEGORIES: TaskCategory[] = ['work', 'personal', 'content'];
const BLOCKER_CATEGORIES: BlockerCategory[] = [
  'underestimated_time',
  'distracted_procrastination',
  'scope_creep',
  'external_dependency',
  'low_energy_burnout',
  'poor_clarity',
  'other',
];
const RESOLUTIONS: AccountabilityLog['resolution'][] = [
  'rescheduled',
  'eliminated',
  'marked_failed',
];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A string, truncated rather than rejected so a long note still saves. */
const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v.slice(0, LIMITS.text) : undefined;

const reqStr = (v: unknown): string | null => {
  const s = str(v);
  return s && s.length > 0 ? s : null;
};

const reqId = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= LIMITS.id ? v : null;

const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

/** Non-negative finite number; anything else (NaN, Infinity, strings) is dropped. */
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

const bool = (v: unknown): boolean => v === true;

/** Nullable date string. `null` is meaningful here — an explicitly cleared date. */
const nullableStr = (v: unknown): string | null | undefined => {
  if (v === null) return null;
  return str(v);
};

function sanitizeSubtask(raw: unknown): SubTask | null {
  if (!isRecord(raw)) return null;
  const id = reqId(raw.id);
  if (!id) return null;
  return {
    id,
    content: str(raw.content) ?? '',
    completed: bool(raw.completed),
    priority: oneOf(raw.priority, PRIORITIES) ?? 'normal',
  };
}

export function sanitizeTask(raw: unknown): Task | null {
  if (!isRecord(raw)) return null;
  const id = reqId(raw.id);
  if (!id) return null;

  return {
    id,
    content: str(raw.content) ?? '',
    originalRawInput: str(raw.originalRawInput),
    parsedDate: nullableStr(raw.parsedDate) ?? null,
    deferUntil: str(raw.deferUntil),
    status: oneOf(raw.status, TASK_STATUSES) ?? 'inbox',
    category: oneOf(raw.category, TASK_CATEGORIES),
    completionState: oneOf(raw.completionState, COMPLETION_STATES) ?? 'pending',
    createdAt: str(raw.createdAt) ?? new Date().toISOString(),
    completedAt: str(raw.completedAt),
    failureReason: str(raw.failureReason),
    blockerCategory: oneOf(raw.blockerCategory, BLOCKER_CATEGORIES),
    subtasks: Array.isArray(raw.subtasks)
      ? raw.subtasks
          .slice(0, LIMITS.subtasks)
          .map(sanitizeSubtask)
          .filter((s): s is SubTask => s !== null)
      : [],
    notes: str(raw.notes) ?? '',
    projectId: reqId(raw.projectId) ?? undefined,
    // Checked against the project's members before it is stored.
    assigneeId: reqId(raw.assigneeId) ?? undefined,
  };
}

function sanitizeLog(raw: unknown): AccountabilityLog | null {
  if (!isRecord(raw)) return null;
  const id = reqId(raw.id);
  const taskId = reqStr(raw.taskId);
  if (!id || !taskId) return null;

  return {
    id,
    taskId,
    taskTitle: str(raw.taskTitle) ?? '',
    category: oneOf(raw.category, BLOCKER_CATEGORIES) ?? 'other',
    reason: str(raw.reason) ?? '',
    loggedAt: str(raw.loggedAt) ?? new Date().toISOString(),
    statusAtFailure: oneOf(raw.statusAtFailure, TASK_STATUSES) ?? 'inbox',
    resolution: oneOf(raw.resolution, RESOLUTIONS) ?? 'marked_failed',
    originalDueDate: nullableStr(raw.originalDueDate),
    newDueDate: nullableStr(raw.newDueDate),
  };
}

function sanitizeSession(raw: unknown): PomodoroSession | null {
  if (!isRecord(raw)) return null;
  const id = reqId(raw.id);
  const startedAt = reqStr(raw.startedAt);
  const endedAt = reqStr(raw.endedAt);
  if (!id || !startedAt || !endedAt) return null;

  return {
    id,
    label: str(raw.label) ?? '',
    taskId: str(raw.taskId),
    source: oneOf(raw.source, ['focus', 'pomodoro'] as const) ?? 'pomodoro',
    plannedMs: num(raw.plannedMs) ?? 0,
    startedAt,
    endedAt,
    workedMs: num(raw.workedMs) ?? 0,
    pausedMs: num(raw.pausedMs) ?? 0,
    pauseCount: num(raw.pauseCount) ?? 0,
    outcome: oneOf(raw.outcome, ['completed', 'abandoned'] as const) ?? 'abandoned',
  };
}

const MISS_REASONS: MissReason[] = [...BLOCKER_CATEGORIES, 'not_needed'];
const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

const taskRef = (raw: unknown): { taskId: string; title: string } | null => {
  if (!isRecord(raw)) return null;
  const taskId = reqStr(raw.taskId);
  return taskId ? { taskId, title: str(raw.title) ?? '' } : null;
};

function sanitizeDay(raw: unknown): DayRecord | null {
  if (!isRecord(raw)) return null;
  const id = reqId(raw.id);
  if (!id || !DAY_ID.test(id)) return null;
  const list = <T>(v: unknown, fn: (x: unknown) => T | null): T[] =>
    Array.isArray(v) ? v.slice(0, 200).map(fn).filter((x): x is T => x !== null) : [];

  const day: DayRecord = {
    id,
    plannedAt: str(raw.plannedAt) ?? new Date().toISOString(),
    planned: list(raw.planned, taskRef),
  };
  const c = raw.checkIn;
  if (isRecord(c)) {
    day.checkIn = {
      at: str(c.at) ?? new Date().toISOString(),
      missed: list(c.missed, (m) => {
        const ref = taskRef(m);
        return ref && isRecord(m) ? { ...ref, reason: oneOf(m.reason, MISS_REASONS) ?? 'other' } : null;
      }),
      tomorrow: list(c.tomorrow, (t) => reqStr(t)),
      note: str(c.note),
    };
  }
  return day;
}

/** Drops duplicate ids — the first occurrence wins, matching the client arrays. */
function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

function pick<T extends { id: string }>(
  value: unknown,
  fn: (raw: unknown) => T | null,
  limit: number
): T[] {
  return Array.isArray(value)
    ? dedupeById(value.slice(0, limit).map(fn).filter((v): v is T => v !== null))
    : [];
}

const ids = (value: unknown, limit: number): string[] =>
  Array.isArray(value) ? value.slice(0, limit).map(reqId).filter((v): v is string => v !== null) : [];

function sanitizeUpdate(raw: unknown): TaskUpdate | null {
  if (!isRecord(raw) || !isRecord(raw.set)) return null;
  const id = reqId(raw.id);
  if (!id) return null;
  return {
    id,
    // Field values are checked once merged into the stored task; see patchTasks.
    set: raw.set as TaskPatch,
    subtasksBase: Array.isArray(raw.subtasksBase)
      ? pick(raw.subtasksBase, sanitizeSubtask, LIMITS.subtasks)
      : undefined,
  };
}

/** Turns an untrusted request body into a delta safe to apply. */
export function sanitizeDelta(body: unknown): StateDelta {
  const b = isRecord(body) ? body : {};
  const list = <T extends { id: string }>(
    value: unknown,
    fn: (raw: unknown) => T | null,
    limit: number
  ) => ({
    // A bare array is a tab still running the version that sent whole snapshots.
    // Its rows are taken, but it no longer gets to delete what it did not know.
    upsert: pick(isRecord(value) ? value.upsert : value, fn, limit),
    remove: isRecord(value) ? ids(value.remove, limit) : [],
  });

  const tasks = isRecord(b.tasks) ? b.tasks : { create: b.tasks };
  return {
    tasks: {
      create: pick(tasks.create, sanitizeTask, LIMITS.tasks),
      update: pick(tasks.update, sanitizeUpdate, LIMITS.tasks),
      remove: ids(tasks.remove, LIMITS.tasks),
      order: Array.isArray(tasks.order) ? ids(tasks.order, LIMITS.tasks * 2) : undefined,
    },
    logs: list(b.logs, sanitizeLog, LIMITS.logs),
    sessions: list(b.sessions, sanitizeSession, LIMITS.sessions),
    days: list(b.days, sanitizeDay, LIMITS.days),
  };
}

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */

interface OwnedDoc {
  _id: string;
  userId: string;
}

/** Private records: one writer, no sharing. Keyed by owner so nobody can reach another's. */
async function readOwned<T>(name: string, userId: string, newestFirst: (item: T) => string): Promise<T[]> {
  const docs = await (await getDb())
    .collection<OwnedDoc>(name)
    .find({ userId }, { projection: { _id: 0, userId: 0, order: 0 } })
    .toArray();
  return (docs as T[]).sort((a, b) => newestFirst(b).localeCompare(newestFirst(a)));
}

async function writeOwned<T extends { id: string }>(
  name: string,
  userId: string,
  { upsert, remove }: { upsert: T[]; remove: string[] }
): Promise<boolean> {
  if (upsert.length === 0 && remove.length === 0) return false;
  const docId = (id: string) => `${userId}:${id}`;
  await (await getDb()).collection<OwnedDoc>(name).bulkWrite(
    [
      ...upsert.map((item) => ({
        replaceOne: { filter: { _id: docId(item.id) }, replacement: { userId, ...item }, upsert: true },
      })),
      ...(remove.length ? [{ deleteMany: { filter: { userId, _id: { $in: remove.map(docId) } } } }] : []),
    ],
    { ordered: false }
  );
  return true;
}

export async function loadUserState(userId: string, known?: Project[]): Promise<UserState> {
  await ensureIndexes();
  const projects = known ?? (await listProjects(userId));
  const [tasks, logs, sessions, days] = await Promise.all([
    loadTasks(userId, projects),
    readOwned<AccountabilityLog>('accountability_logs', userId, (l) => l.loggedAt),
    readOwned<PomodoroSession>('sessions', userId, (s) => s.endedAt),
    readOwned<DayRecord>('days', userId, (d) => d.id),
  ]);
  return { tasks, logs, sessions, days, projects };
}

/** `rejected` is true when something was refused, so the client should reload. */
export async function applyDelta(userId: string, delta: StateDelta): Promise<{ rejected: boolean }> {
  await ensureIndexes();
  const [tasks, ...owned] = await Promise.all([
    applyTaskDelta(userId, delta.tasks),
    writeOwned('accountability_logs', userId, delta.logs),
    writeOwned('sessions', userId, delta.sessions),
    writeOwned('days', userId, delta.days),
  ]);
  if (owned.some(Boolean)) await bump([userKey(userId)]);
  return tasks;
}
