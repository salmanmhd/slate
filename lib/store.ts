import { useMemo } from 'react';
import { create } from 'zustand';
import { get, set, setMany } from 'idb-keyval';
import { AccountabilityLog, AppView, BlockerCategory, CategoryFilter, CompletionState, DayRecord, PomodoroSession, Priority, Project, SubTask, Task, TaskCategory, TaskStatus } from '@/types/matrix';
import { CATEGORY_BY_ID } from './categories';
import { parseTaskInput } from './nlp-parser';
import { dayKey, snapshotPlan } from './day-plan';
import { playCompleteSound } from './sound';
import { EMPTY_STATE, diffState, isMine, mergeState, type SyncState } from './merge';
import { configureSync, getSyncBase, pullRemoteState, resetSync, scheduleSync, syncNow } from './sync';

const TASKS_STORAGE_KEY = 'focus_matrix_tasks_v1';
const LOGS_STORAGE_KEY = 'focus_matrix_logs_v1';
const SESSIONS_STORAGE_KEY = 'focus_matrix_sessions_v1';
const DAYS_STORAGE_KEY = 'slate_days_v1';
const PROJECTS_STORAGE_KEY = 'slate_projects_v1';
/** The last state the server confirmed; what differs from it is still unsent. */
const SYNC_BASE_KEY = 'slate_sync_base_v1';
const TIMER_STORAGE_KEY = 'focus_matrix_timer_v1';
/** Set once this account's cache has been reconciled with the server at least once. */
const SYNCED_MARKER_KEY = 'focus_matrix_synced_v1';

/**
 * MongoDB is the source of truth now that accounts exist; IndexedDB is kept as
 * a per-user cache so the app opens instantly and keeps working offline.
 *
 * Keys are scoped by account — two people signing in on the same browser must
 * never see each other's cached tasks.
 */
let activeUserId: string | null = null;
const scopedKey = (base: string) => (activeUserId ? `${base}::${activeUserId}` : base);

/** A block older than this on restore is stale; it is dropped, never logged. */
const STALE_BLOCK_MS = 12 * 3600_000;
/** How far past its deadline a block may be found and still count as completed. */
const GRACE_MS = 10 * 60_000;

/** One shape for tasks from the server, the cache and older versions alike. */
const normalizeTask = (t: Task): Task => ({
  ...t,
  notes: t.notes || '',
  // Tasks saved before categories existed simply have none.
  category: t.category && t.category in CATEGORY_BY_ID ? t.category : undefined,
  deferUntil: typeof t.deferUntil === 'string' ? t.deferUntil : undefined,
  subtasks: (t.subtasks || []).map((s) => ({ ...s, priority: s.priority || 'normal' })),
});

const normalizeState = (state: SyncState): SyncState => ({
  tasks: state.tasks.map(normalizeTask),
  logs: state.logs,
  sessions: state.sessions,
  days: state.days,
});

export type AppDialog = { kind: 'connect' } | { kind: 'share'; projectId: string };

interface MatrixState {
  /** The signed-in account. */
  userId: string | null;
  /**
   * Your own tasks and every task of the projects you are in. Pages about *your*
   * work read `useMyTasks()` instead, which leaves out what is not on you.
   */
  tasks: Task[];
  projects: Project[];
  /** The project open on the Projects page; null shows the list. */
  activeProjectId: string | null;
  openProject: (projectId: string | null) => void;
  /** Sharing and AI-connection panes. Held here so the header knows to stay off the keyboard. */
  dialog: AppDialog | null;
  openDialog: (dialog: AppDialog) => void;
  closeDialog: () => void;
  /** Share a task with a project, or take it back with null. */
  setTaskProject: (taskId: string, projectId: string | null) => void;
  assignTask: (taskId: string, userId: string | null) => void;
  logs: AccountabilityLog[];
  isHydrated: boolean;
  activeView: AppView;
  /**
   * Which context you are working in. Session-only: a mode is about the hour
   * you are in, not a setting worth restoring days later.
   */
  activeCategory: CategoryFilter;
  setActiveCategory: (category: CategoryFilter) => void;
  setTaskCategory: (taskId: string, category: TaskCategory | undefined) => void;
  activeModalTaskId: string | null;
  /** Live text in the Capture field. Held here so a keystroke typed anywhere
   *  in the app can land in it without a copy-into-local-state round trip. */
  captureDraft: string;
  accountabilityModalTask: Task | null;
  accountabilityModalResolutionDefault?: 'rescheduled' | 'eliminated' | 'marked_failed';
  /** Set right after a stuck log, so the app can hand over one concrete next move. */
  stuckNextStep: StuckNextStep | null;
  closeStuckNextStep: () => void;
  /** Non-null while the Decide quick-add modal is open; holds its draft. */
  quickAddDraft: string | null;
  openQuickAdd: (initial?: string) => void;
  closeQuickAdd: () => void;

  /**
   * Session work timer. Held here rather than in FocusView so glancing at the
   * matrix mid-block does not kill a running timer. Deliberately not persisted —
   * a timer that survives a browser restart is a lie about when you sat down.
   */
  timer: TimerState;
  setTimer: (patch: Partial<TimerState>) => void;
  /** Start, or resume after a pause. The context is only read on a fresh start. */
  startTimer: (context: TimerContext, durationMs?: number) => void;
  pauseTimer: () => void;
  /** Ran to zero. */
  finishTimer: () => void;
  /** Cut short, or the length was changed mid-block. */
  stopTimer: (nextDurationMs?: number) => void;

  sessions: PomodoroSession[];
  recordSession: (outcome: 'completed' | 'abandoned') => void;

  /** One record per local day: the morning plan snapshot and the evening check-in. */
  days: DayRecord[];
  /** Takes today's plan snapshot if there is none yet. */
  ensureTodayPlan: () => void;
  saveCheckIn: (dayId: string, checkIn: NonNullable<DayRecord['checkIn']>) => void;
  checkInOpen: boolean;
  setCheckInOpen: (open: boolean) => void;

  /** Loads the signed-in account's data. Server first, local cache as fallback. */
  hydrate: (userId: string) => Promise<void>;
  /** Wipes in-memory state when the session ends, so nothing leaks to the next user. */
  resetForSignOut: () => void;
  setActiveView: (view: AppView) => void;
  setCaptureDraft: (val: string) => void;
  appendCaptureDraft: (char: string) => void;
  openTaskDetailModal: (taskId: string) => void;
  closeTaskDetailModal: () => void;

  // Task CRUD
  addTask: (rawInput: string, customStatus?: TaskStatus, initialSubtasks?: { content: string; priority: Priority }[], initialNotes?: string, explicitCategory?: TaskCategory, projectId?: string) => Task;
  addBulkTasks: (items: Array<{ rawInput: string; customStatus?: TaskStatus; category?: TaskCategory; initialNotes?: string }>) => Task[];
  updateTask: (id: string, updates: Partial<Task>) => void;
  editTaskContent: (id: string, newContent: string) => void;
  editTaskNotes: (id: string, notes: string) => void;
  editTaskDate: (id: string, rawDateInput: string) => void;
  editTaskExactDate: (id: string, isoDate: string | null) => void;
  /** Push a task out of Focus until `until`. Its deadline is untouched. */
  deferTask: (id: string, until: string | null) => void;
  /**
   * Deletion is only reachable through a confirmation — there is deliberately
   * no unguarded delete for a caller to reach for.
   */
  pendingDeleteTaskId: string | null;
  requestDeleteTask: (id: string) => void;
  cancelDeleteTask: () => void;
  confirmDeleteTask: () => void;
  moveTask: (taskId: string, targetStatus: TaskStatus) => void;
  reorderTasks: (activeId: string, overId: string, status: TaskStatus) => void;
  toggleTaskCompletion: (taskId: string) => boolean;

  // Subtasks
  addSubtask: (taskId: string, content: string, priority?: Priority) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteSubtask: (taskId: string, subtaskId: string) => void;
  editSubtask: (taskId: string, subtaskId: string, updates: Partial<SubTask>) => void;
  reorderSubtasks: (taskId: string, fromIndex: number, toIndex: number) => void;
  /** "I can't do this step right now" — send it to the back of the queue. */
  deferSubtask: (taskId: string, subtaskId: string) => void;
  moveSubtaskPriority: (taskId: string, subtaskId: string, direction: 'up' | 'down') => void;

  // Accountability
  openAccountabilityModal: (task: Task, defaultResolution?: 'rescheduled' | 'eliminated' | 'marked_failed') => void;
  closeAccountabilityModal: () => void;
  recordAccountability: (
    taskId: string,
    category: BlockerCategory,
    reason: string,
    resolution: 'rescheduled' | 'eliminated' | 'marked_failed',
    newDueDate?: string | null
  ) => void;

  clearAllData: () => Promise<void>;
}

export interface StuckNextStep {
  taskId: string;
  category: BlockerCategory;
  resolution: 'rescheduled' | 'eliminated' | 'marked_failed';
  /** How many times this task has now been logged as stuck, this one included. */
  stuckCount: number;
}

export const TIMER_PRESETS_MIN = [10, 25, 50] as const;
const DEFAULT_TIMER_MS = 25 * 60_000;

export interface TimerContext {
  label: string;
  taskId?: string;
  source: 'focus' | 'pomodoro';
}

export interface TimerState {
  durationMs: number;
  /** Epoch ms at which the block ends. Non-null exactly while running. */
  deadline: number | null;
  /** Authoritative while paused; kept in step by the ticker while running. */
  remainingMs: number;
  finished: boolean;

  /* Bookkeeping for the session this timer will log when it ends. */
  label: string | null;
  taskId: string | null;
  source: 'focus' | 'pomodoro' | null;
  /** Epoch ms of the first start. Non-null means a session is in flight. */
  startedAt: number | null;
  pausedMs: number;
  pausedAt: number | null;
  pauseCount: number;
}

const INITIAL_TIMER: TimerState = {
  durationMs: DEFAULT_TIMER_MS,
  deadline: null,
  remainingMs: DEFAULT_TIMER_MS,
  finished: false,
  label: null,
  taskId: null,
  source: null,
  startedAt: null,
  pausedMs: 0,
  pausedAt: null,
  pauseCount: 0,
};

/**
 * Written on start/pause/finish/stop only — never on the 500ms tick. Progress
 * is rebuilt from the absolute deadline, so the ticks have nothing to save.
 */
const persistTimer = (timer: TimerState) => {
  if (typeof window === 'undefined') return;
  // Deliberately local-only: a running block belongs to the machine you sat
  // down at, so it is never synced to the account.
  set(scopedKey(TIMER_STORAGE_KEY), timer).catch((err) =>
    console.error('Failed to persist timer:', err)
  );
};

/** Shared by live completion and by restoring a block that ended while away. */
const buildSession = (
  timer: TimerState,
  outcome: 'completed' | 'abandoned',
  endedAt: number
): PomodoroSession | null => {
  if (timer.startedAt === null || !timer.label) return null;

  const pausedMs = timer.pausedMs + (timer.pausedAt ? endedAt - timer.pausedAt : 0);
  // Wall clock minus every pause. Never trust the planned length.
  const workedMs = Math.max(0, endedAt - timer.startedAt - pausedMs);

  // A block barely begun is noise, not history.
  if (workedMs < 30_000 && outcome === 'abandoned') return null;

  return {
    id: `ses-${endedAt}-${Math.random().toString(36).substring(2, 7)}`,
    label: timer.label,
    taskId: timer.taskId ?? undefined,
    source: timer.source ?? 'pomodoro',
    plannedMs: timer.durationMs,
    startedAt: new Date(timer.startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    workedMs,
    pausedMs,
    pauseCount: timer.pauseCount,
    outcome,
  };
};

/**
 * Writes everything this browser keeps for the account in one transaction, the
 * sync baseline included. They have to match: rows saved next to a baseline from
 * another tab would make a task this tab never saw look like one it deleted.
 */
const writeLocalCache = async (changed: Partial<SyncState> = {}) => {
  const base = getSyncBase();
  if (typeof window === 'undefined' || !base) return;
  const state = { ...useMatrixStore.getState(), ...changed };
  try {
    await setMany([
      [scopedKey(TASKS_STORAGE_KEY), state.tasks],
      [scopedKey(LOGS_STORAGE_KEY), state.logs],
      [scopedKey(SESSIONS_STORAGE_KEY), state.sessions],
      [scopedKey(DAYS_STORAGE_KEY), state.days],
      [scopedKey(PROJECTS_STORAGE_KEY), state.projects],
      [scopedKey(SYNC_BASE_KEY), base],
    ]);
  } catch (err) {
    console.error('Failed to persist to IndexedDB:', err);
  }
};

/**
 * Writes the local cache and queues a debounced push to the account. The cache
 * write is awaited so callers keep their existing guarantees; the server write
 * is fire-and-forget, so no mutation ever waits on the network.
 */
const persist = async (changed: Partial<SyncState>) => {
  await writeLocalCache(changed);
  if (activeUserId) scheduleSync();
};

const persistDays = (days: DayRecord[]) => persist({ days });

const persistData = (tasks: Task[], logs: AccountabilityLog[], sessions?: PomodoroSession[]) =>
  persist({ tasks, logs, ...(sessions ? { sessions } : {}) });

export const useMatrixStore = create<MatrixState>((setStore, getStore) => ({
  userId: null,
  tasks: [],
  projects: [],
  activeProjectId: null,
  openProject: (projectId) => setStore({ activeView: 'projects', activeProjectId: projectId }),

  dialog: null,
  openDialog: (dialog) => setStore({ dialog }),
  closeDialog: () => setStore({ dialog: null }),

  setTaskProject: (taskId, projectId) => {
    getStore().updateTask(taskId, { projectId: projectId ?? undefined, assigneeId: undefined });
  },

  assignTask: (taskId, userId) => {
    getStore().updateTask(taskId, { assigneeId: userId ?? undefined });
  },

  logs: [],
  isHydrated: false,
  activeView: 'focus',
  activeCategory: 'all',
  activeModalTaskId: null,
  captureDraft: '',
  accountabilityModalTask: null,
  accountabilityModalResolutionDefault: 'rescheduled',
  stuckNextStep: null,
  quickAddDraft: null,

  timer: INITIAL_TIMER,
  sessions: [],
  days: [],
  checkInOpen: false,
  setCheckInOpen: (open) => setStore({ checkInOpen: open }),

  ensureTodayPlan: () => {
    const { days, userId } = getStore();
    const tasks = getStore().tasks.filter((t) => isMine(t, userId));
    const key = dayKey();
    if (days.some((d) => d.id === key)) return;
    // Newest first, capped: a few years of days is plenty for Reflect.
    const next = [snapshotPlan(tasks, days, key), ...days].slice(0, 1000);
    setStore({ days: next });
    persistDays(next);
  },

  saveCheckIn: (dayId, checkIn) => {
    const { days, userId } = getStore();
    const tasks = getStore().tasks.filter((t) => isMine(t, userId));
    const existing = days.find((d) => d.id === dayId) ?? snapshotPlan(tasks, days, dayId);
    const updated = { ...existing, checkIn };
    const next = [updated, ...days.filter((d) => d.id !== dayId)].sort((a, b) => b.id.localeCompare(a.id));
    setStore({ days: next, checkInOpen: false });
    persistDays(next);
  },

  setTimer: (patch) => setStore({ timer: { ...getStore().timer, ...patch } }),

  startTimer: (context, durationMs) => {
    const timer = getStore().timer;
    const now = Date.now();
    const duration = durationMs ?? timer.durationMs;

    // Resuming an in-flight block: close the pause and keep its history.
    if (timer.startedAt !== null && durationMs === undefined) {
      const remaining = timer.remainingMs > 0 ? timer.remainingMs : duration;
      const next: TimerState = {
        ...timer,
        deadline: now + remaining,
        remainingMs: remaining,
        finished: false,
        pausedMs: timer.pausedMs + (timer.pausedAt ? now - timer.pausedAt : 0),
        pausedAt: null,
      };
      setStore({ timer: next });
      persistTimer(next);
      return;
    }

    // A fresh block. Anything still in flight is closed out first.
    if (timer.startedAt !== null) getStore().stopTimer();

    const next: TimerState = {
      ...INITIAL_TIMER,
      durationMs: duration,
      remainingMs: duration,
      deadline: now + duration,
      startedAt: now,
      label: context.label,
      taskId: context.taskId ?? null,
      source: context.source,
    };
    setStore({ timer: next });
    persistTimer(next);
  },

  pauseTimer: () => {
    const timer = getStore().timer;
    if (timer.deadline === null) return;
    const next: TimerState = {
      ...timer,
      remainingMs: Math.max(0, timer.deadline - Date.now()),
      deadline: null,
      pausedAt: Date.now(),
      pauseCount: timer.pauseCount + 1,
      finished: false,
    };
    setStore({ timer: next });
    persistTimer(next);
  },

  finishTimer: () => {
    const timer = getStore().timer;
    setStore({ timer: { ...timer, deadline: null, remainingMs: 0, finished: true } });
    getStore().recordSession('completed');

    // Close the session out. The label and finished flag stay for the UI, but
    // the bookkeeping must reset or the next block would count from this one's
    // start time and log a wildly inflated duration.
    const next: TimerState = {
      ...getStore().timer,
      startedAt: null,
      pausedMs: 0,
      pausedAt: null,
      pauseCount: 0,
    };
    setStore({ timer: next });
    persistTimer(next);
  },

  stopTimer: (nextDurationMs) => {
    const timer = getStore().timer;
    if (timer.startedAt !== null && !timer.finished) {
      getStore().recordSession('abandoned');
    }
    const duration = nextDurationMs ?? timer.durationMs;
    const next: TimerState = { ...INITIAL_TIMER, durationMs: duration, remainingMs: duration };
    setStore({ timer: next });
    persistTimer(next);
  },

  recordSession: (outcome) => {
    const session = buildSession(getStore().timer, outcome, Date.now());
    if (!session) return;

    const nextSessions = [session, ...getStore().sessions];
    setStore({ sessions: nextSessions });
    persistData(getStore().tasks, getStore().logs, nextSessions);
  },

  hydrate: async (userId) => {
    if (typeof window === 'undefined') return;

    // Nothing may sync while accounts are changing over.
    resetSync();
    activeUserId = userId;
    try {
      let localTasks = await get<Task[]>(scopedKey(TASKS_STORAGE_KEY));
      let localLogs = await get<AccountabilityLog[]>(scopedKey(LOGS_STORAGE_KEY));
      let localSessions = await get<PomodoroSession[]>(scopedKey(SESSIONS_STORAGE_KEY));
      const localDays = await get<DayRecord[]>(scopedKey(DAYS_STORAGE_KEY));
      const localProjects = await get<Project[]>(scopedKey(PROJECTS_STORAGE_KEY));
      const storedBase = await get<SyncState>(scopedKey(SYNC_BASE_KEY));
      const storedTimer = await get<TimerState>(scopedKey(TIMER_STORAGE_KEY));
      const hasSyncedBefore = (await get<boolean>(scopedKey(SYNCED_MARKER_KEY))) === true;

      /**
       * Data captured before accounts existed sits under the old unscoped keys.
       * The first account to sign in on this browser adopts it, once — losing
       * someone's existing task list to a login would be indefensible.
       */
      if (!localTasks && !localLogs && !localSessions) {
        const legacyTasks = await get<Task[]>(TASKS_STORAGE_KEY);
        const legacyLogs = await get<AccountabilityLog[]>(LOGS_STORAGE_KEY);
        const legacySessions = await get<PomodoroSession[]>(SESSIONS_STORAGE_KEY);
        if (legacyTasks?.length || legacyLogs?.length || legacySessions?.length) {
          localTasks = legacyTasks;
          localLogs = legacyLogs;
          localSessions = legacySessions;
        }
      }

      const local = normalizeState({
        tasks: localTasks || [],
        logs: localLogs || [],
        sessions: localSessions || [],
        days: localDays || [],
      });

      let remote: Awaited<ReturnType<typeof pullRemoteState>> | null = null;
      try {
        remote = await pullRemoteState();
      } catch (err) {
        console.warn('Could not reach the server; opening from the local cache.', err);
      }
      // Signed out, or switched account, while that was loading.
      if (activeUserId !== userId) return;

      /**
       * What the server last confirmed to this browser. Comparing against it
       * tells an edit made offline (send it) from a row deleted elsewhere (drop
       * it). Without that record the account is authoritative; local data only
       * counts as unsent when it was never synced *and* the account is empty.
       */
      const remoteIsEmpty =
        !remote || (!remote.tasks.some((t) => !t.projectId) && !remote.logs.length && !remote.sessions.length);
      const base = storedBase ?? (!hasSyncedBefore && remoteIsEmpty ? EMPTY_STATE : local);
      const confirmed = remote ? normalizeState(remote) : base;
      const source = remote ? mergeState(base, local, confirmed) : local;
      const projects = remote?.projects ?? localProjects ?? [];

      if (remote) {
        await set(scopedKey(SYNCED_MARKER_KEY), true).catch(() => {});
      }

      /**
       * A reload is not the same as stopping work, so a running block is
       * rebuilt from its absolute deadline and simply carries on.
       *
       * Blocks found already past their deadline are only credited if we are
       * still within the grace window — beyond that we have no idea whether
       * the time was actually worked, and inventing history would poison the
       * one number Reflect is built on.
       */
      const now = Date.now();
      let restoredTimer: TimerState = INITIAL_TIMER;
      let sessions = source.sessions;

      if (storedTimer) {
        const idle: TimerState = {
          ...INITIAL_TIMER,
          durationMs: storedTimer.durationMs,
          remainingMs: storedTimer.durationMs,
        };

        if (storedTimer.startedAt === null) {
          restoredTimer = idle;
        } else if (now - storedTimer.startedAt > STALE_BLOCK_MS) {
          restoredTimer = idle;
        } else if (storedTimer.deadline === null) {
          restoredTimer = storedTimer; // paused; resume picks up the pause clock
        } else if (storedTimer.deadline > now) {
          restoredTimer = { ...storedTimer, remainingMs: storedTimer.deadline - now };
        } else if (now - storedTimer.deadline <= GRACE_MS) {
          const session = buildSession(storedTimer, 'completed', storedTimer.deadline);
          if (session) {
            sessions = [session, ...sessions];
          }
          restoredTimer = {
            ...storedTimer,
            deadline: null,
            remainingMs: 0,
            finished: true,
            startedAt: null,
            pausedMs: 0,
            pausedAt: null,
            pauseCount: 0,
          };
        } else {
          restoredTimer = idle;
        }
      }

      setStore({
        userId,
        tasks: source.tasks,
        projects,
        logs: source.logs,
        sessions,
        days: source.days,
        timer: restoredTimer,
        isHydrated: true,
        // Land where the user actually has something to do: an empty app opens
        // on the blank page you can type into, otherwise straight into Focus.
        activeView: source.tasks.some((t) => isMine(t, userId)) ? 'focus' : 'capture',
      });

      // The sync layer reads the live store rather than being handed a snapshot,
      // so a push always sends the newest state, not the state at queue time.
      configureSync(
        {
          snapshot: () => {
            const { tasks, logs, sessions, days } = getStore();
            return { tasks, logs, sessions, days };
          },
          normalize: normalizeState,
          onSynced: () => {
            writeLocalCache();
          },
          onRemote: (state, nextProjects) => {
            const { activeModalTaskId, activeProjectId, accountabilityModalTask, pendingDeleteTaskId, dialog } = getStore();
            const ids = new Set(state.tasks.map((t) => t.id));
            const keep = (id: string | null) => (id && ids.has(id) ? id : null);
            setStore({
              ...state,
              projects: nextProjects,
              // Nothing may stay open over a task or project that is gone.
              activeModalTaskId: keep(activeModalTaskId),
              pendingDeleteTaskId: keep(pendingDeleteTaskId),
              accountabilityModalTask:
                accountabilityModalTask && ids.has(accountabilityModalTask.id) ? accountabilityModalTask : null,
              activeProjectId: nextProjects.some((p) => p.id === activeProjectId) ? activeProjectId : null,
              dialog:
                dialog?.kind === 'share' && !nextProjects.some((p) => p.id === dialog.projectId) ? null : dialog,
            });
          },
        },
        { base: confirmed, rev: remote?.rev ?? null }
      );

      // The plan is captured the first time the app opens each day.
      getStore().ensureTodayPlan();

      // Persist the reconciled state so a second reload cannot credit the same
      // block twice.
      persistTimer(restoredTimer);

      // Offline edits, or a block credited on restore, still have to go up.
      if (diffState(confirmed, { ...source, sessions })) scheduleSync();
    } catch (err) {
      console.error('Hydration error:', err);
      setStore({ tasks: [], logs: [], sessions: [], isHydrated: true, activeView: 'capture' });
    }
  },

  setActiveView: (view) => setStore({ activeView: view }),

  setActiveCategory: (category) => setStore({ activeCategory: category }),

  setTaskCategory: (taskId, category) => {
    const nextTasks = getStore().tasks.map((t) => (t.id === taskId ? { ...t, category } : t));
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },
  setCaptureDraft: (val) => setStore({ captureDraft: val }),
  appendCaptureDraft: (char) => setStore({ captureDraft: getStore().captureDraft + char }),
  openTaskDetailModal: (taskId) => setStore({ activeModalTaskId: taskId }),
  closeTaskDetailModal: () => setStore({ activeModalTaskId: null }),

  addTask: (rawInput, customStatus, initialSubtasks, initialNotes, explicitCategory, projectId) => {
    // Category comes only from an explicit #tag or explicitCategory.
    const { cleanedContent, parsedDate, category } = parseTaskInput(rawInput);
    const newTask: Task = {
      id: `task-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      content: cleanedContent || rawInput.trim(),
      originalRawInput: rawInput,
      parsedDate: parsedDate ? parsedDate.toISOString() : null,
      status: customStatus || 'inbox',
      category: explicitCategory !== undefined ? explicitCategory : (category ?? undefined),
      completionState: 'pending',
      projectId,
      createdAt: new Date().toISOString(),
      notes: initialNotes || '',
      subtasks: initialSubtasks
        ? initialSubtasks.map((s) => ({
            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            content: s.content,
            completed: false,
            priority: s.priority || 'normal',
          }))
        : [],
    };
    const nextTasks = [newTask, ...getStore().tasks];
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
    return newTask;
  },

  addBulkTasks: (items) => {
    if (items.length === 0) return [];
    const baseTime = Date.now();
    const newTasks: Task[] = items.map((item, index) => {
      const { cleanedContent, parsedDate, category: parsedCat } = parseTaskInput(item.rawInput);
      const createdAt = new Date(baseTime + index).toISOString();
      return {
        id: `task-${baseTime + index}-${Math.random().toString(36).substring(2, 7)}`,
        content: cleanedContent || item.rawInput.trim(),
        originalRawInput: item.rawInput,
        parsedDate: parsedDate ? parsedDate.toISOString() : null,
        status: item.customStatus || 'inbox',
        category: item.category !== undefined ? item.category : (parsedCat ?? undefined),
        completionState: 'pending',
        createdAt,
        notes: item.initialNotes || '',
        subtasks: [],
      };
    });

    const nextTasks = [...newTasks, ...getStore().tasks];
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
    return newTasks;
  },

  updateTask: (id, updates) => {
    const nextTasks = getStore().tasks.map((t) => (t.id === id ? { ...t, ...updates } : t));
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  editTaskContent: (id, newContent) => {
    if (!newContent.trim()) return;
    // Rewriting a title reads dates and #tags out of it, exactly as capture
    // does — typing "today 6pm" into the title should set the deadline.
    const { cleanedContent, parsedDate, category } = parseTaskInput(newContent);
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== id) return t;
      return {
        ...t,
        content: cleanedContent || newContent.trim(),
        // Only overwrite when the new text actually carried one.
        parsedDate: parsedDate ? parsedDate.toISOString() : t.parsedDate,
        category: category ?? t.category,
      };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  editTaskNotes: (id, notes) => {
    const nextTasks = getStore().tasks.map((t) =>
      t.id === id ? { ...t, notes } : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  editTaskDate: (id, rawDateInput) => {
    const { parsedDate } = parseTaskInput(rawDateInput);
    const nextTasks = getStore().tasks.map((t) =>
      t.id === id ? { ...t, parsedDate: parsedDate ? parsedDate.toISOString() : null } : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  editTaskExactDate: (id, isoDate) => {
    const nextTasks = getStore().tasks.map((t) =>
      t.id === id ? { ...t, parsedDate: isoDate } : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  deferTask: (id, until) => {
    const nextTasks = getStore().tasks.map((t) =>
      t.id === id ? { ...t, deferUntil: until ?? undefined } : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  pendingDeleteTaskId: null,
  requestDeleteTask: (id) => setStore({ pendingDeleteTaskId: id }),
  cancelDeleteTask: () => setStore({ pendingDeleteTaskId: null }),

  confirmDeleteTask: () => {
    const id = getStore().pendingDeleteTaskId;
    if (!id) return;
    const nextTasks = getStore().tasks.filter((t) => t.id !== id);
    setStore({
      tasks: nextTasks,
      pendingDeleteTaskId: null,
      // The detail modal cannot outlive the task it is showing.
      activeModalTaskId: getStore().activeModalTaskId === id ? null : getStore().activeModalTaskId,
    });
    persistData(nextTasks, getStore().logs);
  },

  moveTask: (taskId, targetStatus) => {
    const nextTasks = getStore().tasks.map((t) =>
      t.id === taskId ? { ...t, status: targetStatus } : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  reorderTasks: (activeId, overId, status) => {
    const allTasks = [...getStore().tasks];
    const statusTasks = allTasks.filter((t) => t.status === status);
    const otherTasks = allTasks.filter((t) => t.status !== status);
    const oldIndex = statusTasks.findIndex((t) => t.id === activeId);
    const newIndex = statusTasks.findIndex((t) => t.id === overId);
    if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
    const [movedItem] = statusTasks.splice(oldIndex, 1);
    statusTasks.splice(newIndex, 0, movedItem);
    const nextTasks = [...otherTasks, ...statusTasks];
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  toggleTaskCompletion: (taskId) => {
    const task = getStore().tasks.find((t) => t.id === taskId);
    if (!task) return false;

    if (task.completionState !== 'completed') {
      const hasIncompleteSubtasks = (task.subtasks || []).some((s) => !s.completed);
      if (hasIncompleteSubtasks) {
        return false;
      }
    }

    const nextState: CompletionState = task.completionState === 'completed' ? 'pending' : 'completed';
    const nextTasks = getStore().tasks.map((t) =>
      t.id === taskId
        ? { ...t, completionState: nextState, completedAt: nextState === 'completed' ? new Date().toISOString() : undefined }
        : t
    );
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
    if (nextState === 'completed') playCompleteSound('task');
    return true;
  },

  // -- Subtasks --

  addSubtask: (taskId, content, priority = 'normal') => {
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId) return t;
      const sub: SubTask = {
        id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        content,
        completed: false,
        priority,
      };
      return { ...t, subtasks: [...(t.subtasks || []), sub] };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  toggleSubtask: (taskId, subtaskId) => {
    const wasDone = getStore()
      .tasks.find((t) => t.id === taskId)
      ?.subtasks?.find((s) => s.id === subtaskId)?.completed;
    if (wasDone === false) playCompleteSound('step');
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId) return t;
      return {
        ...t,
        subtasks: (t.subtasks || []).map((s) =>
          s.id === subtaskId ? { ...s, completed: !s.completed } : s
        ),
      };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  deleteSubtask: (taskId, subtaskId) => {
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId) return t;
      return { ...t, subtasks: (t.subtasks || []).filter((s) => s.id !== subtaskId) };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  editSubtask: (taskId, subtaskId, updates) => {
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId) return t;
      return {
        ...t,
        subtasks: (t.subtasks || []).map((s) =>
          s.id === subtaskId ? { ...s, ...updates } : s
        ),
      };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  reorderSubtasks: (taskId, fromIndex, toIndex) => {
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId || !t.subtasks) return t;
      const subs = [...t.subtasks];
      const [moved] = subs.splice(fromIndex, 1);
      subs.splice(toIndex, 0, moved);
      return { ...t, subtasks: subs };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  deferSubtask: (taskId, subtaskId) => {
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId || !t.subtasks) return t;
      const target = t.subtasks.find((s) => s.id === subtaskId);
      if (!target) return t;

      return {
        ...t,
        subtasks: [
          ...t.subtasks.filter((s) => s.id !== subtaskId),
          // Demote high priority too, or Focus would sort it straight back
          // to the front and the skip would appear to do nothing.
          { ...target, priority: target.priority === 'high' ? 'normal' : target.priority },
        ],
      };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  moveSubtaskPriority: (taskId, subtaskId, direction) => {
    const priorities: Priority[] = ['high', 'normal', 'low'];
    const nextTasks = getStore().tasks.map((t) => {
      if (t.id !== taskId || !t.subtasks) return t;
      return {
        ...t,
        subtasks: t.subtasks.map((s) => {
          if (s.id !== subtaskId) return s;
          const currentIndex = priorities.indexOf(s.priority || 'normal');
          const newIndex = direction === 'up' 
            ? Math.max(0, currentIndex - 1) 
            : Math.min(priorities.length - 1, currentIndex + 1);
          return { ...s, priority: priorities[newIndex] };
        }),
      };
    });
    setStore({ tasks: nextTasks });
    persistData(nextTasks, getStore().logs);
  },

  // -- Accountability --

  openAccountabilityModal: (task, defaultResolution = 'rescheduled') => {
    setStore({ accountabilityModalTask: task, accountabilityModalResolutionDefault: defaultResolution });
  },

  closeAccountabilityModal: () => {
    setStore({ accountabilityModalTask: null });
  },

  closeStuckNextStep: () => {
    setStore({ stuckNextStep: null });
  },

  openQuickAdd: (initial = '') => {
    setStore({ quickAddDraft: initial });
  },

  closeQuickAdd: () => {
    setStore({ quickAddDraft: null });
  },

  recordAccountability: (taskId, category, reason, resolution, newDueDate) => {
    const task = getStore().tasks.find((t) => t.id === taskId);
    if (!task) return;

    const newLog: AccountabilityLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      taskId: task.id,
      taskTitle: task.content,
      category,
      reason,
      loggedAt: new Date().toISOString(),
      statusAtFailure: task.status,
      resolution,
      originalDueDate: task.parsedDate,
      newDueDate: newDueDate || null,
    };

    let updatedTasks = [...getStore().tasks];
    if (resolution === 'eliminated') {
      updatedTasks = updatedTasks.map((t) =>
        t.id === taskId ? { ...t, status: 'eliminate' as TaskStatus, completionState: 'failed' as CompletionState, failureReason: reason, blockerCategory: category } : t
      );
    } else if (resolution === 'rescheduled') {
      // Defers the task out of Focus and leaves the deadline alone. Writing the
      // new time into parsedDate would silently destroy a real deadline — a
      // task due Friday that you push to Tuesday is still due Friday.
      updatedTasks = updatedTasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              deferUntil: newDueDate || new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
              failureReason: reason,
              blockerCategory: category,
            }
          : t
      );
    } else if (resolution === 'marked_failed') {
      updatedTasks = updatedTasks.map((t) =>
        t.id === taskId ? { ...t, completionState: 'failed' as CompletionState, failureReason: reason, blockerCategory: category } : t
      );
    }
    const nextLogs = [newLog, ...getStore().logs];
    setStore({
      tasks: updatedTasks,
      logs: nextLogs,
      accountabilityModalTask: null,
      stuckNextStep: {
        taskId,
        category,
        resolution,
        stuckCount: nextLogs.filter((l) => l.taskId === taskId).length,
      },
    });
    persistData(updatedTasks, nextLogs);
  },

  clearAllData: async () => {
    // "My data" stops at the edge of a project: the rest belongs to the team.
    const shared = getStore().tasks.filter((t) => t.projectId);
    setStore({ tasks: shared, logs: [], sessions: [], days: [], timer: INITIAL_TIMER });
    await persistData(shared, [], []);
    persistTimer(INITIAL_TIMER);
    // Deleting everything is deliberate and one-way, so it does not wait on the
    // debounce — the account is emptied before this resolves.
    if (activeUserId) await syncNow();
  },

  resetForSignOut: () => {
    // Any queued push is dropped rather than sent: the next request would carry
    // whichever session is now active, and writing one account's tasks into
    // another is far worse than losing the last second of edits.
    resetSync();
    activeUserId = null;
    setStore({
      userId: null,
      tasks: [],
      projects: [],
      activeProjectId: null,
      dialog: null,
      logs: [],
      sessions: [],
      days: [],
      checkInOpen: false,
      timer: INITIAL_TIMER,
      isHydrated: false,
      activeModalTaskId: null,
      accountabilityModalTask: null,
      stuckNextStep: null,
      quickAddDraft: null,
      pendingDeleteTaskId: null,
      captureDraft: '',
    });
  },
}));

/** The tasks that are on you: private ones, and shared ones assigned to you. */
export function useMyTasks(): Task[] {
  const tasks = useMatrixStore((s) => s.tasks);
  const userId = useMatrixStore((s) => s.userId);
  return useMemo(() => tasks.filter((t) => isMine(t, userId)), [tasks, userId]);
}
