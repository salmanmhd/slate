'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { useMatrixStore } from '@/lib/store';
import { formatFriendlyDate } from '@/lib/nlp-parser';
import { InlineText } from '@/components/inline-text';
import type { Task } from '@/types/matrix';

const FIRST = 5;
const MORE = 20;

/** The last few tasks you finished, newest first. */
export function RecentlyCompleted({ tasks }: { tasks: Task[] }) {
  const { projects, openTaskDetailModal, toggleTaskCompletion } = useMatrixStore();
  const [expanded, setExpanded] = React.useState(false);

  const done = React.useMemo(() => {
    // Tasks finished before completion times were kept sort last.
    const at = (t: Task) => (t.completedAt ? new Date(t.completedAt).getTime() : 0);
    return tasks.filter((t) => t.completionState === 'completed').sort((a, b) => at(b) - at(a));
  }, [tasks]);

  if (done.length === 0) return null;
  const more = Math.min(done.length, MORE) - FIRST;

  return (
    <div className="card-depth rounded-2xl border border-border/80 bg-card">
      <div className="border-b border-border/50 px-5 py-4">
        <h3 className="text-xs font-semibold text-foreground">Recently completed</h3>
      </div>

      <ul className="divide-y divide-border/30">
        {done.slice(0, expanded ? MORE : FIRST).map((t) => {
          const project = projects.find((p) => p.id === t.projectId);
          return (
            <li key={t.id} className="flex items-center gap-3 px-5 py-2">
              <button
                onClick={() => toggleTaskCompletion(t.id)}
                aria-label={`Mark as not done: ${t.content}`}
                title="Mark as not done"
                className="focus-ring shrink-0 rounded-full p-0.5"
              >
                <span className="flex size-3.5 items-center justify-center rounded-full bg-foreground text-background">
                  <Check className="size-2" strokeWidth={3} />
                </span>
              </button>
              <button
                onClick={() => openTaskDetailModal(t.id)}
                className="focus-ring min-w-0 flex-1 truncate rounded-md py-1 text-left text-[13px] text-foreground"
              >
                <InlineText text={t.content} tone="soft" />
              </button>
              {project && (
                <span className="hidden max-w-32 shrink-0 truncate text-[11px] text-muted-foreground sm:inline">
                  {project.name}
                </span>
              )}
              {t.completedAt && (
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                  {formatFriendlyDate(t.completedAt)}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {more > 0 && (
        <button
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="focus-ring w-full rounded-b-2xl border-t border-border/50 px-5 py-2.5 text-left text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {expanded ? 'Show fewer' : `Show ${more} more`}
        </button>
      )}
    </div>
  );
}
