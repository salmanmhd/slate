'use client';

import React from 'react';
import { Bell, X } from 'lucide-react';
import { useMatrixStore } from '@/lib/store';
import { useNotifications } from '@/lib/collab';
import type { AppNotification } from '@/types/matrix';

const dayLabel = (iso: string): string => {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(iso))) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
};

export function NotificationBell() {
  const { items, mark } = useNotifications();
  const { openTaskDetailModal, openProject, projects } = useMatrixStore();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const unread = items.filter((n) => !n.readAt).length;

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);

  const go = (n: AppNotification) => {
    mark([n.id], 'read');
    setOpen(false);
    if (n.href) {
      window.location.assign(n.href);
      return;
    }
    if (n.projectId && projects.some((p) => p.id === n.projectId)) openProject(n.projectId);
    if (n.taskId && useMatrixStore.getState().tasks.some((t) => t.id === n.taskId)) openTaskDetailModal(n.taskId);
  };

  const groups = [...Map.groupBy(items, (n) => dayLabel(n.createdAt))];

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="focus-ring relative rounded-md p-1.5 text-muted-foreground transition-colors hover:text-foreground"
        title="Notifications"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-q-do-first" aria-hidden />}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notifications"
          className="absolute top-full -right-16 z-40 mt-2 flex max-h-[70vh] w-[min(22rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-border bg-popover shadow-lg sm:right-0"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-2">
            <h2 className="text-[13px] font-semibold text-foreground">Notifications</h2>
            <div className="flex gap-3 text-xs text-muted-foreground">
              {unread > 0 && (
                <button onClick={() => mark('all', 'read')} className="focus-ring rounded-md hover:text-foreground">
                  Mark all read
                </button>
              )}
              {items.length > 0 && (
                <button onClick={() => mark('all', 'dismissed')} className="focus-ring rounded-md hover:text-foreground">
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {items.length === 0 && (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                Deadlines and news from your projects show up here.
              </p>
            )}
            {groups.map(([label, list]) => (
              <section key={label}>
                <h3 className="px-2 pt-2 pb-1 text-[11px] text-muted-foreground">{label}</h3>
                <ul>
                  {list.map((n) => (
                    <li key={n.id} className="group relative">
                      <button
                        onClick={() => go(n)}
                        className="focus-ring flex w-full items-start gap-2.5 rounded-xl py-2 pr-8 pl-2 text-left transition-colors hover:bg-muted/60"
                      >
                        <span
                          className={`mt-1.5 size-1.5 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-q-do-first'}`}
                          aria-label={n.readAt ? undefined : 'Unread'}
                        />
                        <span className="min-w-0">
                          <span className={`block text-[13px] leading-snug ${n.readAt ? 'text-muted-foreground' : 'text-foreground'}`}>
                            {n.title}
                          </span>
                          {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
                        </span>
                      </button>
                      <button
                        onClick={() => mark([n.id], 'dismissed')}
                        aria-label={`Dismiss: ${n.title}`}
                        className="focus-ring absolute top-2 right-1.5 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
                      >
                        <X className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <DesktopAlerts />
        </div>
      )}
    </div>
  );
}

/** Permission is only ever asked for here, on a click — never on page load. */
function DesktopAlerts() {
  const [permission, setPermission] = React.useState(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );
  if (permission === 'unsupported' || permission === 'granted') return null;
  return (
    <div className="shrink-0 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
      {permission === 'denied' ? (
        'Desktop alerts are blocked. Allow them for this site in your browser settings.'
      ) : (
        <button
          onClick={async () => setPermission(await Notification.requestPermission())}
          className="focus-ring rounded-md text-left hover:text-foreground"
        >
          Turn on desktop alerts for when Slate is open in another tab
        </button>
      )}
    </div>
  );
}
