import { formatDate, t } from '../i18n';
import type { ContextMenuItem } from '../stores/contextMenu';

/** How far ahead a reminder or a scheduled message may be (the server allows a day more). */
export const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** A date as a datetime-local field writes it: local time, to the minute. */
export function fieldValue(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** What such a field holds, or null unless it is within the next year. */
export function fieldTime(value: string): Date | null {
  const at = new Date(value);
  const ahead = at.getTime() - Date.now();
  return ahead > 0 && ahead <= YEAR_MS ? at : null;
}

/** Nine in the morning, `days` from today. */
function morning(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(9, 0, 0, 0);
  return d;
}

/** The times offered for a reminder or a scheduled message, as menu items. */
export function quickTimeItems(onPick: (at: Date) => void, onCustom: () => void): ContextMenuItem[] {
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);
  const at = (d: Date) => formatDate(d, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const pick = (label: string, when: () => Date): ContextMenuItem => ({ label, icon: 'fa-clock', onClick: () => onPick(when()) });
  // Days until next Monday, never today.
  const monday = (8 - new Date().getDay()) % 7 || 7;
  return [
    pick(t('saved.in20Minutes'), () => minutes(20)),
    pick(t('saved.in1Hour'), () => minutes(60)),
    pick(t('saved.in3Hours'), () => minutes(180)),
    pick(t('saved.tomorrow', { time: at(morning(1)) }), () => morning(1)),
    // On a Sunday that is tomorrow, already offered.
    ...(monday > 1 ? [pick(t('saved.nextWeek', { time: at(morning(monday)) }), () => morning(monday))] : []),
    { label: t('saved.pickTime'), icon: 'fa-calendar', onClick: onCustom },
  ];
}
