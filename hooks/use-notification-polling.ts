'use client';

import React from 'react';
import { useMatrixStore } from '@/lib/store';
import { useNotifications } from '@/lib/collab';

const EVERY_MS = 60_000;

/** Checks each minute, when you come back to the tab, and when shared work changes. */
export function useNotificationPolling(enabled: boolean) {
  const load = useNotifications((s) => s.load);
  const reset = useNotifications((s) => s.reset);
  const projects = useMatrixStore((s) => s.projects);

  React.useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    const timer = window.setInterval(load, EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      reset();
    };
  }, [enabled, load, reset]);

  // `projects` is replaced whenever a sync brought something new.
  React.useEffect(() => {
    if (enabled) load();
  }, [enabled, load, projects]);
}
