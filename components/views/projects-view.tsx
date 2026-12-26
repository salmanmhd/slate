'use client';

import React from 'react';
import { ArrowLeft, Check, Circle, FileText, Plus } from 'lucide-react';
import { useMatrixStore } from '@/lib/store';
import { canEditIn, createProject, renameProject, roleOf } from '@/lib/collab';
import { formatFriendlyDate, parseTaskInput } from '@/lib/nlp-parser';
import type { Project, Task, TaskStatus } from '@/types/matrix';
import { isOverdue, useNow } from '@/hooks/use-now';
import { QUADRANTS } from '@/components/quadrants';
import { InlineText } from '@/components/inline-text';
import { AvatarStack, MemberAvatar } from '@/components/member-avatar';
import { ErrorText, fieldClass, primaryButtonClass, useAction } from '@/components/dialog';

export function ProjectsView() {
  const projects = useMatrixStore((s) => s.projects);
  const activeProjectId = useMatrixStore((s) => s.activeProjectId);
  const active = projects.find((p) => p.id === activeProjectId);
  return active ? <ProjectPage key={active.id} project={active} /> : <ProjectList projects={projects} />;
}

/* ──────── All projects ──────── */

function ProjectList({ projects }: { projects: Project[] }) {
  const { tasks, openProject } = useMatrixStore();
  const [name, setName] = React.useState('');
  const { busy, error, run } = useAction();

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    run(async () => {
      const project = await createProject(name.trim());
      setName('');
      openProject(project.id);
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl pt-[8vh] pb-20">
      <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">Projects</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        Tasks you share with other people. What is assigned to you also shows up in Decide and Focus.
      </p>

      <form onSubmit={create} className="mt-6 flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="Name a new project"
          aria-label="Name a new project"
          className={`${fieldClass} flex-1`}
        />
        <button type="submit" disabled={busy || !name.trim()} className={primaryButtonClass}>
          Create project
        </button>
      </form>
      <ErrorText>{error}</ErrorText>

      <ul className="mt-6 divide-y divide-border/60 border-y border-border/60 empty:hidden">
        {projects.map((p) => {
          const own = tasks.filter((t) => t.projectId === p.id);
          const open = own.filter((t) => t.completionState === 'pending').length;
          return (
            <li key={p.id}>
              <button
                onClick={() => openProject(p.id)}
                className="focus-ring flex w-full items-center gap-4 px-2 py-3.5 text-left transition-colors hover:bg-muted/40"
              >
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{p.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {own.length === 0 ? 'No tasks yet' : open === 0 ? 'All done' : `${open} open`}
                </span>
                <AvatarStack members={p.members} max={3} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ──────── One project ──────── */

const SECTIONS: { status: TaskStatus; title: string }[] = [
  { status: 'do_first', title: QUADRANTS.do_first.title },
  { status: 'schedule', title: QUADRANTS.schedule.title },
  { status: 'delegate', title: QUADRANTS.delegate.title },
  { status: 'inbox', title: 'Unsorted' },
  { status: 'eliminate', title: QUADRANTS.eliminate.title },
];

type Filter = 'all' | 'mine' | 'unassigned';

function ProjectPage({ project }: { project: Project }) {
  const { tasks, userId, openProject, openDialog } = useMatrixStore();
  const [filter, setFilter] = React.useState<Filter>('all');
  const [showDone, setShowDone] = React.useState(false);
  const editable = canEditIn([project], project.id, userId);
  const alone = project.members.length === 1;

  const all = tasks.filter((t) => t.projectId === project.id);
  const shown = all.filter(
    (t) => filter === 'all' || (filter === 'mine' ? t.assigneeId === userId : !t.assigneeId)
  );
  const open = shown.filter((t) => t.completionState === 'pending');
  const closed = shown.filter((t) => t.completionState !== 'pending');

  return (
    <div className="mx-auto w-full max-w-3xl pt-6 pb-20">
      <button
        onClick={() => openProject(null)}
        className="focus-ring inline-flex items-center gap-1 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Projects
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <ProjectName project={project} isOwner={roleOf(project, userId) === 'owner'} />
        <AvatarStack members={project.members} />
        <button
          onClick={() => openDialog({ kind: 'share', projectId: project.id })}
          className="focus-ring shrink-0 rounded-xl border border-border px-3.5 py-1.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted"
        >
          {roleOf(project, userId) === 'owner' ? 'Share' : 'People'}
        </button>
      </div>

      {editable ? (
        <AddTask projectId={project.id} />
      ) : (
        <p className="mt-5 text-xs text-muted-foreground">You can view this project. Ask its owner if you need to edit.</p>
      )}

      {all.length > 0 && !alone && (
        <div className="mt-5 flex items-center gap-1" role="group" aria-label="Show">
          {(
            [
              ['all', 'Everyone'],
              ['mine', 'Mine'],
              ['unassigned', 'Unassigned'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={`focus-ring rounded-lg px-2 py-0.5 text-xs transition-colors ${
                filter === id ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {SECTIONS.map(({ status, title }) => {
        const list = open.filter((t) => t.status === status);
        if (list.length === 0) return null;
        return (
          <section key={status} className="mt-6">
            <h2
              className={`px-2.5 text-[13px] font-semibold ${
                status === 'do_first' ? 'text-q-do-first' : 'text-muted-foreground'
              }`}
            >
              {title} <span className="font-normal tabular-nums">{list.length}</span>
            </h2>
            <ul className="mt-1">
              {list.map((t) => (
                <TaskRow key={t.id} task={t} project={project} editable={editable} />
              ))}
            </ul>
          </section>
        );
      })}

      {open.length === 0 && (
        <p className="mt-10 text-center text-[13px] text-muted-foreground">
          {filter === 'mine'
            ? 'Nothing here is assigned to you.'
            : filter === 'unassigned'
              ? 'Every open task has someone on it.'
              : closed.length > 0
                ? 'Everything is done.'
                : editable
                  ? 'No tasks yet. Add the first one above.'
                  : 'No tasks yet.'}
        </p>
      )}

      {closed.length > 0 && (
        <section className="mt-8">
          <button
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
            className="focus-ring rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {showDone ? 'Hide' : 'Show'} {closed.length} finished
          </button>
          {showDone && (
            <ul className="mt-1">
              {closed.map((t) => (
                <TaskRow key={t.id} task={t} project={project} editable={editable} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function ProjectName({ project, isOwner }: { project: Project; isOwner: boolean }) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const { error, run } = useAction();

  if (!isOwner || draft === null) {
    return (
      <div className="min-w-0 flex-1">
        <h1 className="font-heading truncate text-xl font-semibold tracking-tight text-foreground">
          {isOwner ? (
            <button onClick={() => setDraft(project.name)} title="Rename" className="focus-ring max-w-full truncate rounded-md">
              {project.name}
            </button>
          ) : (
            project.name
          )}
        </h1>
        <ErrorText>{error}</ErrorText>
      </div>
    );
  }

  const save = () => {
    const next = draft.trim();
    setDraft(null);
    if (next && next !== project.name) run(() => renameProject(project.id, next));
  };
  return (
    <input
      autoFocus
      value={draft}
      maxLength={80}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') setDraft(null);
      }}
      aria-label="Project name"
      className="font-heading min-w-0 flex-1 border-b border-foreground/30 bg-transparent text-xl font-semibold tracking-tight text-foreground focus:outline-none"
    />
  );
}

function AddTask({ projectId }: { projectId: string }) {
  const addTask = useMatrixStore((s) => s.addTask);
  const [value, setValue] = React.useState('');
  const preview = React.useMemo(() => (value.trim() ? parseTaskInput(value) : null), [value]);

  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        addTask(value.trim(), 'inbox', undefined, undefined, undefined, projectId);
        setValue('');
      }}
    >
      <div className="relative">
        <Plus className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Add a task, like “send the draft friday 3pm”"
          aria-label="Add a task to this project"
          className={`${fieldClass} w-full py-2.5 pl-9 text-sm`}
        />
      </div>
      {preview?.formattedPreview && (
        <p className="mt-1.5 px-1 text-xs text-muted-foreground">Due {preview.formattedPreview}</p>
      )}
    </form>
  );
}

function TaskRow({ task, project, editable }: { task: Task; project: Project; editable: boolean }) {
  const { openTaskDetailModal, toggleTaskCompletion, assignTask } = useMatrixStore();
  const [blocked, setBlocked] = React.useState(false);
  const now = useNow();
  const done = task.completionState === 'completed';
  const pending = task.completionState === 'pending';
  const steps = task.subtasks ?? [];
  const finished = steps.filter((s) => s.completed).length;
  const late = pending && isOverdue(task.parsedDate, now);
  const label = done ? 'Mark as not done' : 'Mark done';

  return (
    <li className="group rounded-xl px-2.5 py-1 transition-colors hover:bg-muted/40">
      <div className="flex items-center gap-3">
        <button
          onClick={() => {
            if (toggleTaskCompletion(task.id)) return;
            setBlocked(true);
            window.setTimeout(() => setBlocked(false), 2200);
          }}
          disabled={!editable}
          aria-label={`${label}: ${task.content}`}
          title={label}
          className="focus-ring shrink-0 rounded-full p-0.5 text-muted-foreground transition-colors enabled:hover:text-foreground"
        >
          {done ? (
            <span className="flex size-3.5 items-center justify-center rounded-full bg-foreground text-background">
              <Check className="size-2" strokeWidth={3} />
            </span>
          ) : (
            <Circle className="size-3.5" strokeWidth={1.5} />
          )}
        </button>

        <button
          onClick={() => openTaskDetailModal(task.id)}
          className={`focus-ring min-w-0 flex-1 rounded-md py-1.5 text-left text-sm leading-relaxed break-words ${
            pending ? 'text-foreground' : 'text-muted-foreground line-through'
          }`}
        >
          <InlineText text={task.content} tone="soft" />
        </button>

        {task.notes && <FileText className="size-3 shrink-0 text-muted-foreground" aria-label="Has notes" />}
        {steps.length > 0 && (
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums" title="Steps done">
            {finished}/{steps.length}
          </span>
        )}
        {task.parsedDate && (
          <span
            className={`shrink-0 text-[11px] whitespace-nowrap ${late ? 'font-semibold text-q-do-first' : 'text-muted-foreground'}`}
          >
            {formatFriendlyDate(task.parsedDate)}
          </span>
        )}
        <AssigneePicker
          task={task}
          project={project}
          disabled={!editable}
          onChange={(id) => assignTask(task.id, id)}
        />
      </div>
      {blocked && (
        <p role="status" className="pb-1 pl-7.5 text-[11px] font-medium text-q-do-first">
          Finish its {steps.length - finished} open {steps.length - finished === 1 ? 'step' : 'steps'} first
        </p>
      )}
    </li>
  );
}

/** An avatar with a native select on top: small, and still works by keyboard and on a phone. */
function AssigneePicker({
  task,
  project,
  disabled,
  onChange,
}: {
  task: Task;
  project: Project;
  disabled: boolean;
  onChange: (userId: string | null) => void;
}) {
  const assignee = project.members.find((m) => m.userId === task.assigneeId);
  return (
    <span className="relative flex size-6 shrink-0 items-center justify-center rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground">
      {assignee ? (
        <MemberAvatar member={assignee} />
      ) : (
        <span className="size-5 rounded-full border border-dashed border-muted-foreground/50" />
      )}
      <AssigneeSelect
        task={task}
        project={project}
        disabled={disabled}
        onChange={onChange}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
    </span>
  );
}

export function AssigneeSelect({
  task,
  project,
  disabled,
  onChange,
  className,
}: {
  task: Task;
  project: Project;
  disabled?: boolean;
  onChange: (userId: string | null) => void;
  className: string;
}) {
  const userId = useMatrixStore((s) => s.userId);
  const assignee = project.members.find((m) => m.userId === task.assigneeId);
  return (
    <select
      value={assignee?.userId ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
      aria-label={`Assigned to, for ${task.content}`}
      title={assignee ? `Assigned to ${assignee.name}` : 'Not assigned'}
      className={className}
    >
      <option value="">Nobody</option>
      {/* Someone who can only view could never finish it. */}
      {project.members
        .filter((m) => m.role !== 'viewer')
        .map((m) => (
          <option key={m.userId} value={m.userId}>
            {m.userId === userId ? `${m.name} (me)` : m.name}
          </option>
        ))}
    </select>
  );
}
