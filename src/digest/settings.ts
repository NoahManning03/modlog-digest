export const DEFAULT_DIGEST_DAY = 1;
export const DEFAULT_DIGEST_HOUR = 14;

export type DeliveryMode = 'discussion' | 'notification';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function dayName(day: number): string {
  return DAY_NAMES[day] ?? 'Monday';
}

/**
 * A Devvit select value is `string[]` (`ValidatedSelectField`, and
 * `flattenFormFieldValue` returns `selectionValue.values`). The settings
 * bridge also wraps a devvit.json default into a one-element array before
 * validation. A plain string or number is still accepted. An empty array,
 * or more than one choice, is not a single selection.
 */
function selectScalar(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.length === 1 ? value[0] : undefined;
}

function parseInteger(value: unknown): number | undefined {
  const scalar = selectScalar(value);
  if (typeof scalar === 'number' && Number.isInteger(scalar)) return scalar;
  if (typeof scalar === 'string' && scalar.trim() !== '') {
    const parsed = Number(scalar);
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

export const DIGEST_DAY_ERROR = 'Choose a day of the week.';
export const DIGEST_HOUR_ERROR = 'Choose an hour from 0 to 23 UTC.';

export function validateDigestDay(value: unknown): { day: number } | { error: string } {
  const day = parseDay(value);
  if (day === undefined) return { error: DIGEST_DAY_ERROR };
  return { day };
}

export function validateDigestHour(value: unknown): { hour: number } | { error: string } {
  const hour = parseHour(value);
  if (hour === undefined) return { error: DIGEST_HOUR_ERROR };
  return { hour };
}

export function parseDelivery(value: unknown): DeliveryMode {
  return selectScalar(value) === 'notification' ? 'notification' : 'discussion';
}

export function parseBoolean(value: unknown, fallback: boolean): boolean {
  const scalar = selectScalar(value);
  if (typeof scalar === 'boolean') return scalar;
  if (scalar === 'true') return true;
  if (scalar === 'false') return false;
  return fallback;
}

export type DigestSettings = {
  day: number;
  hour: number;
  delivery: DeliveryMode;
  anonymizeMods: boolean;
  skipQuietWeeks: boolean;
};

/** Apply the same parsing readDigestSettings uses for values returned by settings.get. */
export function digestSettingsFromStored(stored: {
  day: unknown;
  hour: unknown;
  delivery: unknown;
  anonymizeMods: unknown;
  skipQuietWeeks: unknown;
}): DigestSettings {
  return {
    day: parseDay(stored.day) ?? DEFAULT_DIGEST_DAY,
    hour: parseHour(stored.hour) ?? DEFAULT_DIGEST_HOUR,
    delivery: parseDelivery(stored.delivery),
    anonymizeMods: parseBoolean(stored.anonymizeMods, false),
    skipQuietWeeks: parseBoolean(stored.skipQuietWeeks, false),
  };
}

/** UNIX cron: minute hour day-of-month month day-of-week. Sunday is 0. */
export function weeklyCron(day: number, hour: number): string {
  return `0 ${hour} * * ${day}`;
}

export function canonicalName(name: string): string {
  return name.trim().replace(/^u\//i, '');
}

const PLATFORM_ACCOUNTS = new Set([
  'automoderator',
  'automod',
  'reddit',
  'devvit-dev-bot',
  'modlog-digest',
]);

/**
 * Platform accounts, this app, and any other app usernames passed in.
 * `appAccounts` is how a renamed or additional app account is grouped with
 * AutoModerator instead of the human moderator list.
 */
export function isAutomatedModerator(name: string, appAccounts: readonly string[] = []): boolean {
  const normalized = canonicalName(name).toLowerCase();
  if (!normalized) return false;
  if (PLATFORM_ACCOUNTS.has(normalized) || normalized.startsWith('devvit-')) return true;
  return appAccounts.some((account) => canonicalName(account).toLowerCase() === normalized);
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
