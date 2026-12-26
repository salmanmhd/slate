'use client';

import React from 'react';
import { useMatrixStore } from '@/lib/store';
import * as collab from '@/lib/collab';
import { roleOf } from '@/lib/collab';
import type { Project, ProjectInvite } from '@/types/matrix';
import { CopyButton, Dialog, ErrorText, fieldClass, primaryButtonClass, useAction } from '@/components/dialog';
import { MemberAvatar } from '@/components/member-avatar';

type InviteRole = ProjectInvite['role'];

const joinUrl = (token: string) => `${window.location.origin}/join/${token}`;
const daysLeft = (iso: string) => Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

export function ShareDialog() {
  const dialog = useMatrixStore((s) => s.dialog);
  const projects = useMatrixStore((s) => s.projects);
  const closeDialog = useMatrixStore((s) => s.closeDialog);
  const project = dialog?.kind === 'share' ? projects.find((p) => p.id === dialog.projectId) : undefined;
  if (!project) return null;
  return <ShareContent key={project.id} project={project} onClose={closeDialog} />;
}

function RoleSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: InviteRole;
  onChange: (role: InviteRole) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as InviteRole)}
      aria-label={label}
      disabled={disabled}
      className={`${fieldClass} shrink-0`}
    >
      <option value="editor">Can edit</option>
      <option value="viewer">Can view</option>
    </select>
  );
}

function ShareContent({ project, onClose }: { project: Project; onClose: () => void }) {
  const userId = useMatrixStore((s) => s.userId);
  const isOwner = roleOf(project, userId) === 'owner';
  const members = useAction();

  return (
    <Dialog title={`Share ${project.name}`} onClose={onClose}>
      {isOwner && <Invites projectId={project.id} />}

      <h3 className={`mb-1 text-xs text-muted-foreground ${isOwner ? 'mt-6' : ''}`}>
        {project.members.length === 1 ? 'Only you so far' : `${project.members.length} people`}
      </h3>
      <ul className="divide-y divide-border/50">
        {project.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2.5">
            <MemberAvatar member={m} className="size-7" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-foreground">
                {m.name}
                {m.userId === userId && <span className="font-normal text-muted-foreground"> (you)</span>}
              </p>
              {m.email && <p className="truncate text-xs text-muted-foreground">{m.email}</p>}
            </div>
            {isOwner && m.role !== 'owner' ? (
              <>
                <RoleSelect
                  value={m.role}
                  label={`Access for ${m.name}`}
                  disabled={members.busy}
                  onChange={(role) => members.run(() => collab.setMemberRole(project.id, m.userId, role))}
                />
                <button
                  onClick={() => members.run(() => collab.removeMember(project.id, m.userId))}
                  disabled={members.busy}
                  className="focus-ring rounded-md text-xs text-muted-foreground transition-colors hover:text-destructive"
                  aria-label={`Remove ${m.name}`}
                >
                  Remove
                </button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                {{ owner: 'Owner', editor: 'Can edit', viewer: 'Can view' }[m.role]}
              </span>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{members.error}</ErrorText>

      <EndProject project={project} isOwner={isOwner} onDone={onClose} />
    </Dialog>
  );
}

function Invites({ projectId }: { projectId: string }) {
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState<InviteRole>('editor');
  const [invites, setInvites] = React.useState<ProjectInvite[]>([]);
  const [note, setNote] = React.useState<string | null>(null);
  const { busy, error, run } = useAction();

  React.useEffect(() => {
    let current = true;
    collab.listInvites(projectId).then(
      (list) => current && setInvites(list),
      () => {}
    );
    return () => {
      current = false;
    };
  }, [projectId]);

  const invite = (to?: string) =>
    run(async () => {
      setNote(null);
      const { invite: made, emailed } = await collab.createInvite(projectId, role, to);
      setInvites(await collab.listInvites(projectId));
      if (to) {
        setEmail('');
        setNote(emailed ? `Invite sent to ${made.email}.` : `Invite ready. Copy the link below and send it to ${made.email}.`);
      }
    });

  return (
    <section>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) invite(email.trim());
        }}
      >
        <input
          autoFocus
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          aria-label="Email address to invite"
          className={`${fieldClass} flex-1`}
        />
        <RoleSelect value={role} onChange={setRole} label="Access for new people" />
        <button type="submit" disabled={busy || !email.trim()} className={primaryButtonClass}>
          Invite
        </button>
      </form>
      <button
        onClick={() => invite()}
        disabled={busy}
        className="focus-ring mt-2.5 rounded-md text-xs font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-50"
      >
        Create a link anyone can use to {role === 'viewer' ? 'view' : 'edit'}
      </button>
      <ErrorText>{error}</ErrorText>
      {note && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {note}
        </p>
      )}

      {invites.length > 0 && (
        <ul className="mt-4 divide-y divide-border/50 rounded-xl border border-border/60 px-3">
          {invites.map((i) => (
            <li key={i.token} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-foreground">{i.email ?? 'Anyone with the link'}</p>
                <p className="text-xs text-muted-foreground">
                  {i.role === 'viewer' ? 'Can view' : 'Can edit'}, {daysLeft(i.expiresAt)}{' '}
                  {daysLeft(i.expiresAt) === 1 ? 'day' : 'days'} left
                </p>
              </div>
              <CopyButton text={joinUrl(i.token)} label="Copy link" />
              <button
                onClick={() =>
                  run(async () => {
                    await collab.revokeInvite(projectId, i.token);
                    setInvites((list) => list.filter((x) => x.token !== i.token));
                  })
                }
                disabled={busy}
                className="focus-ring rounded-md text-xs text-muted-foreground transition-colors hover:text-destructive"
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Deleting takes everyone's tasks, so it asks for a second, differently worded click. */
function EndProject({ project, isOwner, onDone }: { project: Project; isOwner: boolean; onDone: () => void }) {
  const userId = useMatrixStore((s) => s.userId);
  const taskCount = useMatrixStore((s) => s.tasks.filter((t) => t.projectId === project.id).length);
  const [asking, setAsking] = React.useState(false);
  const { busy, error, run } = useAction();

  const confirm = () =>
    run(() =>
      isOwner ? collab.deleteProject(project.id) : collab.removeMember(project.id, userId as string)
    ).then((ok) => ok && onDone());

  return (
    <div className="mt-6 border-t border-border/50 pt-4">
      {asking ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {isOwner
              ? `This deletes the project${
                  taskCount ? ` and its ${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}` : ''
                } for everyone. It cannot be undone.`
              : 'You lose access until someone invites you again. Your tasks here stay, unassigned.'}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setAsking(false)}
              className="focus-ring rounded-xl px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Keep
            </button>
            <button
              onClick={confirm}
              disabled={busy}
              className="focus-ring rounded-xl bg-destructive px-4 py-1.5 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
            >
              {isOwner ? 'Delete project' : 'Leave project'}
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAsking(true)}
          className="focus-ring rounded-md text-xs font-medium text-destructive/80 transition-colors hover:text-destructive"
        >
          {isOwner ? 'Delete project…' : 'Leave project…'}
        </button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
