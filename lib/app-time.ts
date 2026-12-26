/**
 * The server runs in UTC, but "today" has to mean the user's day. One offset
 * for the whole app — Slate is single-timezone. Defaults to IST.
 */
export const TZ_OFFSET_MINUTES = Number(process.env.MAIL_TZ_OFFSET_MINUTES ?? 330);
const TZ_OFFSET_MS = TZ_OFFSET_MINUTES * 60_000;
const DAY_MS = 24 * 3600_000;

const pad = (n: number) => String(n).padStart(2, '0');

/** "+05:30" */
export const TZ_OFFSET_LABEL = `${TZ_OFFSET_MINUTES < 0 ? '-' : '+'}${pad(
  Math.floor(Math.abs(TZ_OFFSET_MINUTES) / 60)
)}:${pad(Math.abs(TZ_OFFSET_MINUTES) % 60)}`;

/** Epoch ms of local midnight for the day `now` falls in, shifted by `days`. */
export function localDayStart(now: number, days = 0): number {
  const local = now + TZ_OFFSET_MS;
  return local - (local % DAY_MS) - TZ_OFFSET_MS + days * DAY_MS;
}

/** The instant as local wall-clock ISO, e.g. "2026-03-04T17:00:00+05:30". */
export const toLocalIso = (at: number | string): string =>
  new Date(new Date(at).getTime() + TZ_OFFSET_MS).toISOString().slice(0, 19) + TZ_OFFSET_LABEL;

export const formatDateInAppZone = (iso: string): string =>
  new Date(new Date(iso).getTime() + TZ_OFFSET_MS).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });

/** "Wed, 4 Mar" */
export const formatDayInAppZone = (iso: string): string =>
  new Date(new Date(iso).getTime() + TZ_OFFSET_MS).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/**
 * Reads a deadline as written by an assistant. A date alone means the end of
 * that day; a time without an offset means the app's own timezone.
 */
export function parseDeadline(value: string): string | null {
  const text = value.trim();
  const m = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i);
  if (!m) return null;
  const [, date, time, seconds, zone] = m;
  const day = new Date(`${date}T00:00:00Z`);
  // Rejects dates like 31 February, which Date would quietly roll over.
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
  const offset = zone ? zone.toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, '$1:$2') : TZ_OFFSET_LABEL;
  const at = new Date(`${date}T${time ?? '23:59'}${seconds ?? ':00'}${offset}`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}
