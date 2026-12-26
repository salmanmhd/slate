import { create } from 'zustand';
import type { ApiToken, AppNotification, Project, ProjectInvite, ProjectRole } from '@/types/matrix';
import { syncNow } from './sync';

/* ------------------------------------------------------------------ *
 * Requests. Unlike task edits these are not local-first: sharing something
 * is only true once the server agrees, so callers wait and show failures.
 * ------------------------------------------------------------------ */

async function request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      cache: 'no-store',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach Slate. Check your connection.');
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

/** Runs a change, then loads what it did to projects and tasks. */
async function change<T>(method: string, path: string, body?: unknown): Promise<T> {
  const data = await request<T>(method, path, body);
  await syncNow();
  return data;
}

const at = (projectId: string, rest = '') => `/api/projects/${encodeURIComponent(projectId)}${rest}`;

export const createProject = (name: string) =>
  change<{ project: Project }>('POST', '/api/projects', { name }).then((r) => r.project);
export const renameProject = (id: string, name: string) => change('PATCH', at(id), { name });
export const deleteProject = (id: string) => change('DELETE', at(id));
export const setMemberRole = (id: string, userId: string, role: ProjectRole) =>
  change('PATCH', at(id, `/members/${encodeURIComponent(userId)}`), { role });
export const removeMember = (id: string, userId: string) =>
  change('DELETE', at(id, `/members/${encodeURIComponent(userId)}`));

export const listInvites = (id: string) =>
  request<{ invites: ProjectInvite[] }>('GET', at(id, '/invites')).then((r) => r.invites);
export const createInvite = (id: string, role: ProjectInvite['role'], email?: string) =>
  request<{ invite: ProjectInvite; emailed: boolean }>('POST', at(id, '/invites'), { role, email });
export const revokeInvite = (id: string, token: string) => request('DELETE', at(id, '/invites'), { token });
export const acceptInvite = (token: string) =>
  request<{ projectId: string }>('POST', `/api/invites/${encodeURIComponent(token)}/accept`);

export const listTokens = () => request<{ tokens: ApiToken[] }>('GET', '/api/tokens').then((r) => r.tokens);
export const createToken = (name: string, scope: ApiToken['scope']) =>
  request<{ token: ApiToken; secret: string }>('POST', '/api/tokens', { name, scope });
export const revokeToken = (id: string) => request('DELETE', '/api/tokens', { id });

export const roleOf = (project: Project | undefined, userId: string | null): ProjectRole | undefined =>
  project?.members.find((m) => m.userId === userId)?.role;

/** Private tasks are always yours to change; shared ones unless you only view. */
export const canEditIn = (projects: Project[], projectId: string | undefined, userId: string | null): boolean => {
  if (!projectId) return true;
  const role = roleOf(projects.find((p) => p.id === projectId), userId);
  return role === 'owner' || role === 'editor';
};

/* ------------------------------------------------------------------ *
 * Notifications
 * ------------------------------------------------------------------ */

interface NotificationState {
  items: AppNotification[];
  load: () => Promise<void>;
  mark: (ids: string[] | 'all', as: 'read' | 'dismissed') => void;
  reset: () => void;
}

/** Already on screen or already popped up. Null until the first load. */
let announced: Set<string> | null = null;

/** Only while you are looking elsewhere, and never for what was there on arrival. */
function popUp(items: AppNotification[]) {
  const fresh = announced ? items.filter((n) => !n.readAt && !announced!.has(n.id)) : [];
  announced = new Set(items.map((n) => n.id));
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.visibilityState !== 'hidden') return;
  for (const n of fresh.slice(0, 3)) {
    try {
      // The tag makes several open tabs show one popup, not one each.
      const popup = new Notification(n.title, { body: n.body, tag: n.id });
      popup.onclick = () => {
        window.focus();
        popup.close();
      };
    } catch {
      /* Some mobile browsers only allow these from a service worker. */
    }
  }
}

export const useNotifications = create<NotificationState>((set, get) => ({
  items: [],

  load: async () => {
    try {
      const { notifications } = await request<{ notifications: AppNotification[] }>('GET', '/api/notifications');
      popUp(notifications);
      set({ items: notifications });
    } catch {
      /* Offline: the last list stays, and the next poll tries again. */
    }
  },

  mark: (ids, as) => {
    const hit = (n: AppNotification) => ids === 'all' || ids.includes(n.id);
    const now = new Date().toISOString();
    set({
      items:
        as === 'dismissed'
          ? get().items.filter((n) => !hit(n))
          : get().items.map((n) => (hit(n) && !n.readAt ? { ...n, readAt: now } : n)),
    });
    request('PATCH', '/api/notifications', { ids, as }).catch(() => {});
  },

  reset: () => {
    announced = null;
    set({ items: [] });
  },
}));
