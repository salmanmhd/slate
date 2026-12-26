export type TaskStatus = 'inbox' | 'do_first' | 'schedule' | 'delegate' | 'eliminate';
export type CompletionState = 'pending' | 'completed' | 'failed';
export type Priority = 'high' | 'normal' | 'low';

/** Which part of your life a task belongs to. Optional — capture stays frictionless. */
export type TaskCategory = 'work' | 'personal' | 'content';
/** The context you are working in. 'all' means no filtering. */
export type CategoryFilter = TaskCategory | 'all';

export type BlockerCategory =
  | 'underestimated_time'
  | 'distracted_procrastination'
  | 'scope_creep'
  | 'external_dependency'
  | 'low_energy_burnout'
  | 'poor_clarity'
  | 'other';

export interface BlockerMeta {
  id: BlockerCategory;
  label: string;
  description: string;
  icon: string;
  color: string;
}

export interface AccountabilityLog {
  id: string;
  taskId: string;
  taskTitle: string;
  category: BlockerCategory;
  reason: string;
  loggedAt: string;
  statusAtFailure: TaskStatus;
  resolution: 'rescheduled' | 'eliminated' | 'marked_failed';
  originalDueDate?: string | null;
  newDueDate?: string | null;
}

export interface SubTask {
  id: string;
  content: string;
  completed: boolean;
  priority: Priority;
}

export interface Task {
  id: string;
  content: string;
  originalRawInput?: string;
  /** Deadline — when it must be *finished*. Never hides a task from Focus. */
  parsedDate: string | null;
  /** "Not before" — while this is in the future, Focus skips the task. */
  deferUntil?: string;
  status: TaskStatus;
  category?: TaskCategory;
  completionState: CompletionState;
  createdAt: string;
  completedAt?: string;
  failureReason?: string;
  blockerCategory?: BlockerCategory;
  subtasks?: SubTask[];
  notes?: string;
  /** Set when the task lives in a shared project; absent means it is private. */
  projectId?: string;
  /** Who is on the hook. Only meaningful inside a project. */
  assigneeId?: string;
  /** Set by the server, so whoever handed a task over hears when it is done. */
  createdBy?: string;
}

export type ProjectRole = 'owner' | 'editor' | 'viewer';

export interface ProjectMember {
  userId: string;
  role: ProjectRole;
  name: string;
  email?: string;
  imageUrl?: string;
  joinedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  members: ProjectMember[];
}

export interface ProjectInvite {
  token: string;
  role: Exclude<ProjectRole, 'owner'>;
  /** Present on an email invite: only that person can use it. */
  email?: string;
  createdAt: string;
  expiresAt: string;
}

export type NotificationKind =
  | 'project_invite'
  | 'member_joined'
  | 'task_assigned'
  | 'task_completed'
  | 'deadline_changed'
  | 'task_due_soon'
  | 'task_overdue';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  createdAt: string;
  readAt?: string;
  taskId?: string;
  projectId?: string;
  /** Where a click goes when it is not a task, e.g. an invite page. */
  href?: string;
}

/** A credential an AI assistant uses to reach this account over MCP. */
export interface ApiToken {
  id: string;
  name: string;
  scope: 'read' | 'write';
  /** First characters only — the full token is shown once and never stored. */
  hint: string;
  createdAt: string;
  lastUsedAt?: string;
}

export type AppView = 'capture' | 'decide' | 'focus' | 'timer' | 'reflect' | 'projects';

/** One work block, recorded when it ends. The unit of the focus history. */
export interface PomodoroSession {
  id: string;
  /** What you said you were doing. Free text, or the task title when started from Focus. */
  label: string;
  /** Present only when the block was started against a real task. */
  taskId?: string;
  source: 'focus' | 'pomodoro';
  plannedMs: number;
  startedAt: string;
  endedAt: string;
  /** Wall-clock time minus every pause — the honest number. */
  workedMs: number;
  pausedMs: number;
  pauseCount: number;
  /** 'completed' ran the clock to zero; 'abandoned' was cut short. */
  outcome: 'completed' | 'abandoned';
}

export interface MatrixQuadrantConfig {
  id: TaskStatus;
  title: string;
  subtitle: string;
  urgency: string;
  importance: string;
  badgeColor: string;
  bgGradient: string;
  borderColor: string;
  accentColor: string;
  iconName: string;
}

/** Why a planned task didn't happen, as picked in the evening check-in. */
export type MissReason = BlockerCategory | 'not_needed';

/**
 * One calendar day (local time). The plan is a snapshot taken the first time
 * the app opens that day, so "planned vs done" compares against what the day
 * actually started with, not whatever the list looks like later.
 */
export interface DayRecord {
  /** Local date, YYYY-MM-DD. */
  id: string;
  plannedAt: string;
  planned: { taskId: string; title: string }[];
  checkIn?: {
    at: string;
    missed: { taskId: string; title: string; reason: MissReason }[];
    /** Picked as tomorrow's top tasks; they join tomorrow's plan. */
    tomorrow: string[];
    note?: string;
  };
}
