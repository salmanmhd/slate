import { randomBytes, randomUUID } from 'node:crypto';
import { getDb } from '@/lib/mongodb';
import { AppError } from '@/lib/errors';
import { findUserIdByEmail, getProfile } from '@/lib/profile';
import { sendEmail } from '@/lib/email/send';
import { inviteEmail } from '@/lib/email/invite';
import type { Project, ProjectInvite, ProjectMember, ProjectRole } from '@/types/matrix';
import { ensureIndexes } from './indexes';
import { notify } from './notifications';
import { bump, projectKey, userKey } from './revisions';

interface ProjectDoc extends Omit<Project, 'id'> {
  _id: string;
}

interface InviteDoc extends Omit<ProjectInvite, 'token'> {
  _id: string;
  projectId: string;
  invitedBy: string;
  expireAt: Date;
}

const MAX_PROJECTS = 100;
const MAX_MEMBERS = 50;
const MAX_OPEN_INVITES = 50;
const INVITE_DAYS = 7;

const RANK: Record<ProjectRole, number> = { viewer: 0, editor: 1, owner: 2 };

const projects = async () => (await getDb()).collection<ProjectDoc>('projects');
const invites = async () => (await getDb()).collection<InviteDoc>('project_invites');

const toProject = ({ _id, ...rest }: ProjectDoc): Project => ({ id: _id, ...rest });

export const roleIn = (project: Project, userId: string): ProjectRole | null =>
  project.members.find((m) => m.userId === userId)?.role ?? null;

export const canEdit = (project: Project | undefined, userId: string): boolean => {
  const role = project && roleIn(project, userId);
  return !!role && RANK[role] >= RANK.editor;
};

const nameIn = (project: Project, userId: string) =>
  project.members.find((m) => m.userId === userId)?.name ?? 'Someone';

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  if (!name) throw new AppError(400, 'Give the project a name.');
  return name;
}

const cleanDescription = (value: unknown): string | undefined =>
  (typeof value === 'string' && value.trim().slice(0, 500)) || undefined;

const cleanRole = (value: unknown): ProjectInvite['role'] => {
  if (value !== 'editor' && value !== 'viewer') {
    throw new AppError(400, 'Role must be editor or viewer.');
  }
  return value;
};

export async function listProjects(userId: string): Promise<Project[]> {
  await ensureIndexes();
  const docs = await (await projects()).find({ 'members.userId': userId }).sort({ createdAt: 1 }).toArray();
  return docs.map(toProject);
}

/**
 * The one gate in front of every project operation. Someone outside a project
 * gets the same answer as for one that does not exist.
 */
export async function requireProject(
  userId: string,
  projectId: string,
  atLeast: ProjectRole = 'viewer'
): Promise<Project> {
  const doc = await (await projects()).findOne({ _id: projectId, 'members.userId': userId });
  if (!doc) throw new AppError(404, 'Project not found.');
  const project = toProject(doc);
  if (RANK[roleIn(project, userId) as ProjectRole] < RANK[atLeast]) {
    throw new AppError(
      403,
      atLeast === 'owner' ? 'Only the project owner can do that.' : 'You can view this project but not change it.'
    );
  }
  return project;
}

async function memberFor(userId: string, role: ProjectRole): Promise<ProjectMember> {
  const { name, email, imageUrl } = await getProfile(userId);
  return { userId, role, name, email, imageUrl, joinedAt: new Date().toISOString() };
}

export async function createProject(
  userId: string,
  input: { name: unknown; description?: unknown }
): Promise<Project> {
  await ensureIndexes();
  const name = cleanName(input.name);
  if ((await (await projects()).countDocuments({ 'members.userId': userId })) >= MAX_PROJECTS) {
    throw new AppError(409, `You can be in up to ${MAX_PROJECTS} projects.`);
  }
  const doc: ProjectDoc = {
    _id: randomUUID(),
    name,
    description: cleanDescription(input.description),
    createdAt: new Date().toISOString(),
    members: [await memberFor(userId, 'owner')],
  };
  await (await projects()).insertOne(doc);
  await bump([userKey(userId)]);
  return toProject(doc);
}

export async function updateProject(
  userId: string,
  projectId: string,
  input: { name?: unknown; description?: unknown }
): Promise<void> {
  await requireProject(userId, projectId, 'owner');
  const set: Partial<ProjectDoc> = {};
  if (input.name !== undefined) set.name = cleanName(input.name);
  if (input.description !== undefined) set.description = cleanDescription(input.description) ?? '';
  if (Object.keys(set).length === 0) return;
  await (await projects()).updateOne({ _id: projectId }, { $set: set });
  await bump([projectKey(projectId)]);
}

/** Takes the project's tasks with it, for everyone. */
export async function deleteProject(userId: string, projectId: string): Promise<void> {
  const project = await requireProject(userId, projectId, 'owner');
  const db = await getDb();
  // The project goes first: once it is gone nobody can reach the rest.
  await (await projects()).deleteOne({ _id: projectId });
  await Promise.all([
    db.collection('project_tasks').deleteMany({ projectId }),
    db.collection('notifications').deleteMany({ projectId }),
    (await invites()).deleteMany({ projectId }),
  ]);
  await bump([projectKey(projectId), ...project.members.map((m) => userKey(m.userId))]);
}

/* ------------------------------------------------------------------ *
 * Members
 * ------------------------------------------------------------------ */

export async function setMemberRole(
  userId: string,
  projectId: string,
  memberId: string,
  role: unknown
): Promise<void> {
  const next = cleanRole(role);
  const project = await requireProject(userId, projectId, 'owner');
  const current = roleIn(project, memberId);
  if (!current) throw new AppError(404, 'That person is not in this project.');
  if (current === 'owner') throw new AppError(400, 'The owner’s role cannot be changed.');
  await (await projects()).updateOne(
    { _id: projectId, 'members.userId': memberId },
    { $set: { 'members.$.role': next } }
  );
  // A viewer could not finish what is assigned to them.
  if (next === 'viewer') await unassign(projectId, memberId);
  await bump([projectKey(projectId)]);
}

/** Their tasks stay with the team, waiting for someone new. */
async function unassign(projectId: string, memberId: string): Promise<void> {
  await (await getDb())
    .collection('project_tasks')
    .updateMany({ projectId, assigneeId: memberId }, { $unset: { assigneeId: '' }, $inc: { v: 1 } });
}

/** Removing someone else takes the owner; anyone but the owner may leave. */
export async function removeMember(userId: string, projectId: string, memberId: string): Promise<void> {
  const project = await requireProject(userId, projectId, memberId === userId ? 'viewer' : 'owner');
  const current = roleIn(project, memberId);
  if (!current) throw new AppError(404, 'That person is not in this project.');
  if (current === 'owner') {
    throw new AppError(400, 'The owner cannot leave. Delete the project instead.');
  }
  const db = await getDb();
  await (await projects()).updateOne({ _id: projectId }, { $pull: { members: { userId: memberId } } });
  await Promise.all([
    unassign(projectId, memberId),
    db.collection('notifications').deleteMany({ userId: memberId, projectId }),
  ]);
  await bump([projectKey(projectId), userKey(memberId)]);
}

/* ------------------------------------------------------------------ *
 * Invites — a link anyone can use, or one bound to an email address
 * ------------------------------------------------------------------ */

const toInvite = (d: InviteDoc): ProjectInvite => ({
  token: d._id,
  role: d.role,
  email: d.email,
  createdAt: d.createdAt,
  expiresAt: d.expiresAt,
});

export const inviteUrl = (baseUrl: string, token: string) => `${baseUrl}/join/${token}`;

export async function listInvites(userId: string, projectId: string): Promise<ProjectInvite[]> {
  await requireProject(userId, projectId, 'owner');
  const docs = await (await invites())
    .find({ projectId, expireAt: { $gt: new Date() } })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toInvite);
}

export async function createInvite(
  userId: string,
  projectId: string,
  input: { role: unknown; email?: unknown },
  baseUrl: string
): Promise<{ invite: ProjectInvite; emailed: boolean }> {
  const role = cleanRole(input.role);
  const project = await requireProject(userId, projectId, 'owner');

  let email: string | undefined;
  if (input.email !== undefined && input.email !== null && input.email !== '') {
    email = String(input.email).trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) {
      throw new AppError(400, 'That does not look like an email address.');
    }
    if (project.members.some((m) => m.email?.toLowerCase() === email)) {
      throw new AppError(409, 'They are already in this project.');
    }
  }

  const col = await invites();
  // Inviting the same address again, or making a new link, replaces the old one.
  await col.deleteMany({ projectId, ...(email ? { email } : { email: { $exists: false }, role }) });
  if ((await col.countDocuments({ projectId, expireAt: { $gt: new Date() } })) >= MAX_OPEN_INVITES) {
    throw new AppError(409, 'Too many open invites. Cancel some first.');
  }

  const now = Date.now();
  const expireAt = new Date(now + INVITE_DAYS * 24 * 3600_000);
  const doc: InviteDoc = {
    _id: randomBytes(24).toString('base64url'),
    projectId,
    role,
    email,
    invitedBy: userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: expireAt.toISOString(),
    expireAt,
  };
  await col.insertOne(doc);

  let emailed = false;
  if (email) {
    const inviter = nameIn(project, userId);
    const url = inviteUrl(baseUrl, doc._id);
    const [invitee, sent] = await Promise.all([
      findUserIdByEmail(email),
      sendEmail({ to: email, ...inviteEmail({ inviter, project: project.name, role, url }) }),
    ]);
    emailed = sent.success;
    if (!sent.success && !sent.skipped) console.error('[invites] email failed:', sent.error);
    if (invitee) {
      await notify([
        {
          userId: invitee,
          kind: 'project_invite',
          title: `${inviter} invited you to ${project.name}`,
          body: role === 'viewer' ? 'You’ll be able to view it.' : 'You’ll be able to add and edit tasks.',
          projectId,
          href: `/join/${doc._id}`,
        },
      ]);
    }
  }
  return { invite: toInvite(doc), emailed };
}

export async function revokeInvite(userId: string, projectId: string, token: string): Promise<void> {
  await requireProject(userId, projectId, 'owner');
  await (await invites()).deleteOne({ _id: token, projectId });
}

export interface InvitePreview {
  projectName: string;
  inviter: string;
  role: ProjectInvite['role'];
  memberCount: number;
  alreadyMember: boolean;
}

async function openInvite(token: string): Promise<{ invite: InviteDoc; project: Project }> {
  // Expiry is checked here too: Mongo only sweeps expired rows once a minute.
  const invite = await (await invites()).findOne({ _id: token, expireAt: { $gt: new Date() } });
  const doc = invite && (await (await projects()).findOne({ _id: invite.projectId }));
  if (!invite || !doc) {
    throw new AppError(410, 'This invite has expired or was cancelled. Ask for a new one.');
  }
  return { invite, project: toProject(doc) };
}

/** What someone sees before deciding. Never the tasks or who is inside. */
export async function previewInvite(userId: string, token: string): Promise<InvitePreview> {
  const { invite, project } = await openInvite(token);
  return {
    projectName: project.name,
    inviter: nameIn(project, invite.invitedBy),
    role: invite.role,
    memberCount: project.members.length,
    alreadyMember: roleIn(project, userId) !== null,
  };
}

export async function acceptInvite(userId: string, token: string): Promise<string> {
  const { invite, project } = await openInvite(token);
  if (roleIn(project, userId)) return project.id;

  if (invite.email && !(await getProfile(userId)).verifiedEmails.includes(invite.email)) {
    throw new AppError(
      403,
      `This invite is for ${invite.email}. Sign in with that address, or ask for a link instead.`
    );
  }

  const member = await memberFor(userId, invite.role);
  // Conditions sit in the filter so two clicks at once cannot join twice.
  const res = await (await projects()).updateOne(
    {
      _id: project.id,
      'members.userId': { $ne: userId },
      [`members.${MAX_MEMBERS - 1}`]: { $exists: false },
    },
    { $push: { members: member } }
  );
  if (res.modifiedCount === 0) {
    const now = await (await projects()).findOne({ _id: project.id, 'members.userId': userId });
    if (now) return project.id;
    throw new AppError(409, 'This project is full.');
  }

  // An email invite is for one person; a link stays open for the next.
  if (invite.email) await (await invites()).deleteOne({ _id: token });

  await notify(
    project.members
      .filter((m) => m.role === 'owner')
      .map((m) => ({
        userId: m.userId,
        kind: 'member_joined' as const,
        title: `${member.name} joined ${project.name}`,
        projectId: project.id,
      }))
  );
  await bump([projectKey(project.id), userKey(userId)]);
  return project.id;
}
