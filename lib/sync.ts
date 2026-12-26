import type { Project } from '@/types/matrix';
import { EMPTY_STATE, diffState, mergeState, type SyncState } from './merge';

/**
 * Background sync.
 *
 * The store stays local-first: every edit lands in memory and IndexedDB at
 * once, and the server catches up a moment later. This tab is only one of
 * several writers, so what goes up is the difference from `base` — the last
 * state the server confirmed — and what comes down is merged around whatever
 * has not gone up yet. See lib/merge.ts.
 *
 * A failed push is not an error the user must handle: `base` stays where it
 * was, so the same difference goes out with the next attempt.
 */

const ENDPOINT = '/api/state';

/** Long enough that a burst of edits collapses into one write, short enough
 *  that closing the tab a second later still catches the flush. */
const DEBOUNCE_MS = 800;
/** Browsers refuse larger bodies on requests that outlive the page. */
const KEEPALIVE_MAX = 60_000;

const POLL_VISIBLE_MS = 10_000;
const POLL_HIDDEN_MS = 60_000;

export interface RemoteState extends SyncState {
  rev: string;
  projects: Project[];
}

interface SyncHooks {
  /** The live store, or null before anything is loaded. */
  snapshot: () => SyncState | null;
  /** Newer state from the server, already merged with unsent local edits. */
  onRemote: (state: SyncState, projects: Project[]) => void;
  /** Brings server rows into the exact shape the store uses. */
  normalize: (state: SyncState) => SyncState;
  /** The baseline moved. It is saved, so offline edits survive a reload. */
  onSynced: () => void;
}

let hooks: SyncHooks | null = null;
let base: SyncState = EMPTY_STATE;
let rev: string | null = null;
/** Changes when the account does, so a late reply cannot reach the next one. */
let generation = 0;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
/** Pushes and pulls take turns: a pull overtaking a push would undo the edit. */
let queue: Promise<unknown> = Promise.resolve();

/** Null until an account is loaded. */
export const getSyncBase = (): SyncState | null => (hooks ? base : null);

async function fetchRemote(knownRev: string | null): Promise<RemoteState | null> {
  const res = await fetch(knownRev ? `${ENDPOINT}?rev=${knownRev}` : ENDPOINT, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to load state (${res.status})`);
  const data = (await res.json()) as Partial<RemoteState> & { unchanged?: boolean };
  if (data.unchanged) return null;
  return {
    rev: data.rev ?? '',
    tasks: data.tasks ?? [],
    logs: data.logs ?? [],
    sessions: data.sessions ?? [],
    days: data.days ?? [],
    projects: data.projects ?? [],
  };
}

/** The first load, before there is a store to merge into. */
export async function pullRemoteState(): Promise<RemoteState> {
  return (await fetchRemote(null)) as RemoteState;
}

/** Points the sync layer at the live store and at what the server already has. */
export function configureSync(next: SyncHooks, initial: { base: SyncState; rev: string | null }) {
  resetSync();
  hooks = next;
  rev = initial.rev;
  base = initial.base;
  hooks.onSynced();
  bindPageEvents();
  schedulePoll();
}

export function resetSync() {
  generation++;
  if (debounceTimer) clearTimeout(debounceTimer);
  if (pollTimer) clearTimeout(pollTimer);
  debounceTimer = null;
  pollTimer = null;
  hooks = null;
  base = EMPTY_STATE;
  rev = null;
}

async function push(): Promise<void> {
  const mine = generation;
  const state = hooks?.snapshot();
  const delta = state && diffState(base, state);
  if (!state || !delta) return;

  const body = JSON.stringify(delta);
  const res = await fetch(ENDPOINT, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: body.length < KEEPALIVE_MAX,
  });
  if (!res.ok) throw new Error(`Failed to save state (${res.status})`);
  const { rejected } = (await res.json()) as { rejected?: boolean };
  if (mine !== generation) return;
  base = state;
  hooks?.onSynced();
  // Something was refused (a view-only project, a task that is gone). Load the
  // server's version, which replaces what this tab optimistically showed.
  if (rejected) rev = null;
}

async function pull(): Promise<void> {
  const mine = generation;
  const remote = await fetchRemote(rev);
  const local = hooks?.snapshot();
  if (mine !== generation || !hooks || !remote || !local) return;

  const theirs = hooks.normalize(remote);
  const merged = mergeState(base, local, theirs);
  rev = remote.rev;
  base = theirs;
  hooks.onRemote(merged, remote.projects);
  hooks.onSynced();
}

/** Sends what is unsent, then picks up what others changed. */
export function syncNow(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  const run = queue.then(async () => {
    if (!hooks) return;
    await push();
    await pull();
  });
  queue = run.catch((err) => {
    console.warn('Background sync failed, will retry:', err);
  });
  return queue as Promise<void>;
}

/** Queue a push. Repeated calls collapse into a single write. */
export function scheduleSync() {
  if (typeof window === 'undefined') return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(syncNow, DEBOUNCE_MS);
}

function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(
    async () => {
      const mine = generation;
      await syncNow();
      if (mine === generation) schedulePoll();
    },
    document.visibilityState === 'hidden' ? POLL_HIDDEN_MS : POLL_VISIBLE_MS
  );
}

let eventsBound = false;

function bindPageEvents() {
  if (eventsBound || typeof window === 'undefined') return;
  eventsBound = true;

  // Both directions matter: leaving sends the last edit while the page can
  // still speak, returning shows what happened meanwhile.
  document.addEventListener('visibilitychange', () => {
    if (!hooks) return;
    syncNow();
    schedulePoll();
  });
  window.addEventListener('online', () => {
    if (hooks) syncNow();
  });
  // A tab closed mid-debounce would otherwise drop the last edit. `sendBeacon`
  // survives unload where `fetch` does not; sending a change twice is harmless.
  window.addEventListener('pagehide', () => {
    const state = hooks?.snapshot();
    const delta = state && diffState(base, state);
    if (!delta) return;
    navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(delta)], { type: 'application/json' }));
  });
}
