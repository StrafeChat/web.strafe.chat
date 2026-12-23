/** Dates as a datetime-local field writes them, in any timezone rather than this device's. */

/** The wall clock of a timezone at an instant, as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
}

/** The field's value for an instant. */
export function zonedField(at: Date | string, timeZone: string): string {
  return new Date(wallClock(new Date(at).getTime(), timeZone)).toISOString().slice(0, 16);
}

/** The instant a field's value means, or null when it is not a date. */
export function zonedTime(value: string, timeZone: string): Date | null {
  const wall = Date.parse(`${value}Z`);
  if (Number.isNaN(wall)) return null;
  // The offset at the instant itself, which the first guess may be on the wrong side of.
  let at = wall;
  for (let i = 0; i < 2; i++) at = wall - (wallClock(at, timeZone) - at);
  return new Date(at);
}

export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Every timezone the browser knows, the given ones included. */
export function timeZones(...also: string[]): string[] {
  const known = (Intl as { supportedValuesOf?: (key: 'timeZone') => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set([...known, 'UTC', ...also])].sort();
}
