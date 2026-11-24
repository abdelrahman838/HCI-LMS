const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const longDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

/** "Dr. Sara Mahmoud" → "SM" */
export function initials(name: string): string {
  const parts = name
    .replace(/^(dr|eng|ms|mr|mrs|prof)\.\s*/i, '')
    .split(/\s+/)
    .filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

/** "Just now", "10 min ago", "2 h ago", "Yesterday", "3 days ago", "Nov 14" */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (diff < MINUTE) return 'Just now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  if (diff < 2 * DAY) return 'Yesterday';
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)} days ago`;
  return shortDate.format(date);
}

/** Like relativeTime but says "Today" instead of hours — used for "last active". */
export function lastActive(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < DAY) return 'Today';
  if (diff < 2 * DAY) return 'Yesterday';
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)} days ago`;
  return longDate.format(new Date(iso));
}

/** "Nov 17, 2026" */
export function formatDate(iso: string | null | undefined): string {
  return iso ? longDate.format(new Date(iso)) : '—';
}

/** "Sep 20" — accepts ISO datetimes or yyyy-mm-dd (treated as local dates). */
export function formatShortDate(value: string | null | undefined): string {
  if (!value) return '—';
  return shortDate.format(parseDay(value));
}

/** "Sep 20 – Jan 10" */
export function dateRange(start: string, end: string): string {
  return start || end ? `${formatShortDate(start)} – ${formatShortDate(end)}` : '—';
}

/** Parse "yyyy-mm-dd" as a local date (avoids the UTC off-by-one). */
export function parseDay(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
}

export function plural(count: number, word: string, pluralWord = `${word}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? word : pluralWord}`;
}
