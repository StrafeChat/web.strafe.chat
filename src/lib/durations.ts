import { currentLanguage } from '../i18n';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** What the dialogs offer, in seconds. The server takes a timeout of up to 28 days and a
 * temporary ban of up to 366. */
export const TIMEOUT_CHOICES = [MINUTE, 5 * MINUTE, 10 * MINUTE, HOUR, DAY, 7 * DAY, 28 * DAY];
export const BAN_CHOICES = [HOUR, DAY, 7 * DAY, 30 * DAY, 90 * DAY, 365 * DAY];

/** "10 minutes", "1 hour", "7 days" in the interface's language. */
export function durationLabel(seconds: number): string {
  const [unit, size] = seconds >= DAY ? (['day', DAY] as const) : seconds >= HOUR ? (['hour', HOUR] as const) : (['minute', MINUTE] as const);
  return new Intl.NumberFormat(currentLanguage(), { style: 'unit', unit, unitDisplay: 'long' }).format(seconds / size);
}

export const durationOptions = (choices: number[]) => choices.map((s) => ({ value: String(s), label: durationLabel(s) }));
