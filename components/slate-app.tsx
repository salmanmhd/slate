'use client';

import React from 'react';
import { useAuth } from '@clerk/nextjs';
import { useMatrixStore } from '@/lib/store';
import { Header } from '@/components/header';
import { CaptureView } from '@/components/views/capture-view';
import { DecideView, QuickAddModal } from '@/components/views/decide-view';
import { FocusView } from '@/components/views/focus-view';
import { PomodoroView } from '@/components/views/pomodoro-view';
import { AnalyzerView } from '@/components/analyzer/analyzer-view';
import { AccountabilityDialog } from '@/components/accountability/accountability-dialog';
import { StuckNextStep } from '@/components/accountability/stuck-next-step';
import { ProjectsView } from '@/components/views/projects-view';
import { ShareDialog } from '@/components/share-dialog';
import { ConnectDialog } from '@/components/connect-dialog';
import { useNotificationPolling } from '@/hooks/use-notification-polling';
import { TaskDetailModal } from '@/components/task-detail-modal';
import { ConfirmDeleteDialog } from '@/components/confirm-delete-dialog';

export function SlateApp() {
  const { isLoaded, userId } = useAuth();
  const { isHydrated, hydrate, resetForSignOut, activeView, openProject } = useMatrixStore();

  /**
   * Data is loaded per account, so hydration waits for Clerk and re-runs if the
   * signed-in user changes. Signing out clears the store rather than leaving one
   * account's tasks on screen for the next.
   */
  React.useEffect(() => {
    if (!isLoaded) return;
    if (!userId) {
      resetForSignOut();
      return;
    }
    hydrate(userId);
  }, [isLoaded, userId, hydrate, resetForSignOut]);

  useNotificationPolling(isHydrated);

  // Arriving from an invite lands in the project you just joined.
  React.useEffect(() => {
    if (!isHydrated) return;
    const id = new URLSearchParams(window.location.search).get('project');
    if (!id) return;
    window.history.replaceState(null, '', window.location.pathname);
    openProject(id);
  }, [isHydrated, openProject]);

  if (!isLoaded || !isHydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="size-4 rounded-full border-2 border-foreground/15 border-t-foreground/50 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Header />
      <main className="flex-1 px-4 py-4 sm:px-6 lg:px-8">
        {/* Keyed so switching views cross-fades instead of snapping */}
        <div key={activeView} className="animate-fade">
          {activeView === 'capture' && <CaptureView />}
          {activeView === 'decide' && <DecideView />}
          {activeView === 'focus' && <FocusView />}
          {activeView === 'timer' && <PomodoroView />}
          {activeView === 'reflect' && <AnalyzerView />}
          {activeView === 'projects' && <ProjectsView />}
        </div>
      </main>
      <AccountabilityDialog />
      <StuckNextStep />
      <TaskDetailModal />
      <ConfirmDeleteDialog />
      <QuickAddModal />
      <ShareDialog />
      <ConnectDialog />
    </div>
  );
}
