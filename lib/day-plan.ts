import { format } from 'date-fns';
import type { DayRecord, Task } from '@/types/matrix';

const ts = (iso?: string | null) => (iso ? new Date(iso).getTime() : NaN);

const isOpen = (t: Task) => t.completionState === 'pending' && t.status !== 'eliminate';

/**
 * A day's plan: open tasks due by the end of that day, plus Do First tasks
 * that aren't pushed past it. Unsorted tasks don't count — unsorted isn't
 * planned. Shared by the app and the emails so both mean the same thing.
 */
export function planFor(tasks: Task[], dayEnd: number): Task[] {
  return tasks
    .filter(isOpen)
    .filter((t) => t.status !== 'inbox')
    .filter((t) => !(ts(t.deferUntil) >= dayEnd))
    .filter((t) => ts(t.parsedDate) < dayEnd || t.status === 'do_first')
    .sort((a, b) => (ts(a.parsedDate) || Infinity) - (ts(b.parsedDate) || Infinity));
}

/** Local calendar date as YYYY-MM-DD. */
export const dayKey = (d: Date | number = new Date()) => format(d, 'yyyy-MM-dd');

/** Start and end (exclusive) of a YYYY-MM-DD day, in local time. */
export function dayBounds(key: string): [number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

/**
 * Today's snapshot: the computed plan, plus anything last night's check-in
 * picked for today that is still open.
 */
export function snapshotPlan(tasks: Task[], days: DayRecord[], key: string): DayRecord {
  const [, end] = dayBounds(key);
  const planned = planFor(tasks, end);
  const ids = new Set(planned.map((t) => t.id));

  const yesterday = days.find((d) => d.id === dayKey(dayBounds(key)[0] - 1));
  for (const id of yesterday?.checkIn?.tomorrow ?? []) {
    const t = tasks.find((x) => x.id === id);
    if (t && isOpen(t) && !ids.has(id)) {
      planned.unshift(t);
      ids.add(id);
    }
  }

  return {
    id: key,
    plannedAt: new Date().toISOString(),
    planned: planned.map((t) => ({ taskId: t.id, title: t.content })),
  };
}
