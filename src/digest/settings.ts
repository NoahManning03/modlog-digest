export const DEFAULT_DIGEST_DAY = 1;
export const DEFAULT_DIGEST_HOUR = 14;

export type DeliveryMode = 'discussion' | 'notification';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function dayName(day: number): string {
  return DAY_NAMES[day] ?? 'Monday';
}

function parseInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isInteger(parsed)) return parsed;
  }
  return undefined;
}

export function parseDay(value: unknown): number | undefined {
  const day = parseInteger(value);
  if (day === undefined || day < 0 || day > 6) return undefined;
  return day;
}

export function parseHour(value: unknown): number | undefined {
  const hour = parseInteger(value);
  if (hour === undefined || hour < 0 || hour > 23) return undefined;
  return hour;
}

export function parseDelivery(value: unknown): DeliveryMode {
  return value === 'notification' ? 'notification' : 'discussion';
}

export function parseBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

/** UNIX cron: minute hour day-of-month month day-of-week. Sunday is 0. */
export function weeklyCron(day: number, hour: number): string {
  return `0 ${hour} * * ${day}`;
}

export function canonicalName(name: string): string {
  return name.trim().replace(/^u\//i, '');
}

export function isAutomatedModerator(name: string): boolean {
  const normalized = canonicalName(name).toLowerCase();
  return normalized === 'automoderator' || normalized === 'automod' || normalized === 'reddit';
}

/** 0 -> Mod A, 25 -> Mod Z, 26 -> Mod AA. */
export function modLabel(index: number): string {
  let n = index;
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Mod ${letters}`;
}
