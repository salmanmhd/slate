'use client';

import React from 'react';
import { UserButton } from '@clerk/nextjs';
import { useMatrixStore, useMyTasks } from '@/lib/store';
import { AppView } from '@/types/matrix';
import { useTheme } from 'next-themes';
import { LogoMark } from '@/components/logo';
import { NotificationBell } from '@/components/notification-bell';
import { PenLine, LayoutGrid, Target, Timer, LineChart, Users, Plug, Moon, Sun, Check } from 'lucide-react';
import { applyDarkStyle, readDarkStyle, type DarkStyle } from '@/lib/dark-style';

const VIEWS: { id: AppView; icon: React.ReactNode; label: string; key: string }[] = [
  { id: 'capture', icon: <PenLine className="size-3.5" />, label: 'Capture', key: '1' },
  { id: 'decide', icon: <LayoutGrid className="size-3.5" />, label: 'Decide', key: '2' },
  { id: 'focus', icon: <Target className="size-3.5" />, label: 'Focus', key: '3' },
  { id: 'timer', icon: <Timer className="size-3.5" />, label: 'Timer', key: '4' },
  { id: 'reflect', icon: <LineChart className="size-3.5" />, label: 'Reflect', key: '5' },
  { id: 'projects', icon: <Users className="size-3.5" />, label: 'Projects', key: '6' },
];

export function Header() {
  const tasks = useMyTasks();
  const {
    activeView,
    setActiveView,
    dialog,
    openDialog,
    appendCaptureDraft,
    stuckNextStep,
    quickAddDraft,
    openQuickAdd,
    activeModalTaskId,
    accountabilityModalTask,
  } = useMatrixStore();

  // Focus holds a key until a second one follows quickly, so a stray touch
  // on the keyboard never opens anything.
  const focusKeyRef = React.useRef<{ key: string; at: number } | null>(null);

  // 1–6 switch views. Any other printable key jumps straight into Capture with
  // that character already typed — so a thought never has to wait for a click.
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.key === 'Process'
      ) {
        return;
      }

      // A modal owns the keyboard while it is open.
      if (activeModalTaskId || accountabilityModalTask || stuckNextStep || quickAddDraft !== null || dialog) return;
      // The timer page owns Space; don't let it also type into Capture.
      if (activeView === 'timer' && (e.code === 'Space' || e.key === ' ')) return;

      const view = VIEWS.find((v) => v.key === e.key);
      if (view) {
        e.preventDefault();
        setActiveView(view.id);
        return;
      }

      // Projects has its own fields; a stray key must not carry you off to Capture.
      if (activeView === 'projects') return;

      // Focus stays put: two keys in quick succession open the add box over
      // it, one stray key does nothing.
      if (activeView === 'focus') {
        // Space belongs to Focus itself: it starts the timer.
        if (e.key.length !== 1 || e.key === ' ') return;
        const now = Date.now();
        const prev = focusKeyRef.current;
        if (prev && now - prev.at < 1000) {
          focusKeyRef.current = null;
          e.preventDefault();
          openQuickAdd((prev.key + e.key).trimStart());
        } else {
          focusKeyRef.current = e.key.trim() ? { key: e.key, at: now } : null;
        }
        return;
      }

      // Decide keeps you on the board: typing opens a small add box over it.
      if (activeView === 'decide' && e.key.length === 1 && e.key.trim()) {
        e.preventDefault();
        openQuickAdd(e.key);
        return;
      }

      if (e.key.length === 1) {
        e.preventDefault();
        setActiveView('capture');
        appendCaptureDraft(e.key);
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeView, activeModalTaskId, accountabilityModalTask, stuckNextStep, quickAddDraft, dialog, openQuickAdd, setActiveView, appendCaptureDraft]);

  // The inbox is never filtered, so this counts everything unsorted.
  const inboxCount = tasks.filter(
    (t) => t.status === 'inbox' && t.completionState === 'pending'
  ).length;

  // In Focus the chrome recedes so a single task owns the screen; it comes
  // back the moment you reach for it.
  const isFocusMode = activeView === 'focus';

  return (
    <header
      className={`sticky top-0 z-30 border-b border-border/70 bg-background transition-opacity duration-300 ${
        isFocusMode ? 'opacity-55 hover:opacity-100' : 'opacity-100'
      }`}
    >
      <div className="mx-auto flex h-13 max-w-[1600px] items-stretch justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand */}
        <div className="flex items-center gap-2">
          <LogoMark className="size-5" />
          <span className="hidden text-sm font-semibold tracking-tight text-foreground sm:inline">
            Slate
          </span>
        </div>

        {/* Plain text tabs; the current page is underlined. Shortcuts stay in the tooltip. */}
        <nav aria-label="Views" className="flex h-full items-stretch gap-4 sm:gap-7">
          {VIEWS.map((v) => {
            const isActive = activeView === v.id;
            return (
              <button
                key={v.id}
                onClick={() => setActiveView(v.id)}
                aria-current={isActive ? 'page' : undefined}
                title={`${v.label} · press ${v.key}`}
                className={`focus-ring relative -mb-px flex items-center gap-1.5 border-b-2 text-[13px] transition-colors ${
                  isActive
                    ? 'border-foreground font-semibold text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="sm:hidden">{v.icon}</span>
                <span className="hidden sm:inline">{v.label}</span>
                {v.id === 'decide' && inboxCount > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-foreground/70"
                    title={`${inboxCount} unsorted`}
                    aria-label={`${inboxCount} unsorted`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={() => openDialog({ kind: 'connect' })}
            className="focus-ring rounded-md p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            title="Connect your AI"
            aria-label="Connect your AI"
          >
            <Plug className="size-4" />
          </button>
          <NotificationBell />
          <ThemeMenu />

          {/* Account. Sized to sit level with the theme button, not tower over it. */}
          <UserButton appearance={{ elements: { avatarBox: 'size-7' } }} />
        </div>
      </div>
    </header>
  );
}

/* ──────── Theme menu ──────── */

const THEME_CHOICES: { id: 'light' | DarkStyle; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'warm', label: 'Warm dark' },
  { id: 'black', label: 'True black' },
];

/** Light, warm dark or true black. Dark mood is kept per browser. */
function ThemeMenu() {
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = React.useState(false);
  const [darkStyle, setDarkStyle] = React.useState<DarkStyle>(() =>
    typeof window === 'undefined' ? 'warm' : readDarkStyle()
  );
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);

  const current = resolvedTheme === 'dark' ? darkStyle : 'light';

  const choose = (id: 'light' | DarkStyle) => {
    if (id === 'light') {
      setTheme('light');
    } else {
      applyDarkStyle(id);
      setDarkStyle(id);
      setTheme('dark');
    }
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="focus-ring rounded-md p-1.5 text-muted-foreground transition-colors hover:text-foreground"
        title="Theme"
        aria-label="Theme"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Moon className="size-4 dark:hidden" />
        <Sun className="hidden size-4 dark:block" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-40 mt-2 w-40 rounded-xl border border-border bg-popover p-1 shadow-lg"
        >
          {THEME_CHOICES.map((c) => (
            <button
              key={c.id}
              role="menuitemradio"
              aria-checked={current === c.id}
              onClick={() => choose(c.id)}
              className="focus-ring flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
            >
              {c.label}
              {current === c.id && <Check className="size-3.5 text-muted-foreground" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
