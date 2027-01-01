import { actionLabel } from './labels.ts';
import { canonicalName, isAutomatedModerator, modLabel } from './settings.ts';
import {
  COMMENT_REMOVAL_TYPES,
  NO_REASON,
  POST_REMOVAL_TYPES,
  REASON_MATCH_MS,
  REMOVAL_TYPES,
  SPAM_REASON,
  WINDOW_MS,
  type CountRow,
  type DigestAction,
  type DigestInput,
  type DigestReport,
  type ModRow,
  type RemovalReasonRef,
  type UserRow,
} from './types.ts';

type WindowName = 'current' | 'prior';

type Totals = {
  current: number;
  prior: number;
};

type ReasonCandidate = {
  moderatorName: string;
  createdAtMs: number;
  label: string;
  used: boolean;
};

const GENERIC_DETAILS = new Set([
  'remove',
  'removed',
  'confirm_spam',
  'spam',
  'unspam',
  'approved',
  'deleted',
  'confirm spam',
]);

export function windowFor(createdAt: Date, now: Date): WindowName | undefined {
  const age = now.getTime() - createdAt.getTime();
  // `now` is taken before the fetches, so an action can be newer than it.
  // Count that action in the current week instead of dropping it.
  if (age >= WINDOW_MS * 2) return undefined;
  if (age < WINDOW_MS) return 'current';
  return 'prior';
}

function bump(map: Map<string, Totals>, key: string, window: WindowName): void {
  const row = map.get(key) ?? { current: 0, prior: 0 };
  row[window] += 1;
  map.set(key, row);
}

function bumpUser(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function sortedCounts(map: Map<string, Totals>): CountRow[] {
  return [...map.entries()]
    .map(([label, totals]) => ({ label, current: totals.current, prior: totals.prior }))
    .sort((a, b) => b.current - a.current || b.prior - a.prior || a.label.localeCompare(b.label));
}

function sortedUsers(map: Map<string, number>): UserRow[] {
  return [...map.entries()]
    .map(([username, count]) => ({ username, count }))
    .sort((a, b) => b.count - a.count || a.username.localeCompare(b.username));
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function firstLine(value: string): string {
  return value.split(/\r?\n/u)[0]?.trim() ?? '';
}

function meaningfulText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || GENERIC_DETAILS.has(trimmed.toLowerCase())) return undefined;
  return trimmed;
}

function looksLikeOpaqueId(value: string): boolean {
  return /^[0-9a-f-]{16,}$/iu.test(value);
}

/** A token that is only digits. New saved responses log one of these, not the title. */
function isBareNumber(value: string): boolean {
  return /^\d+$/u.test(value);
}

function isIdToken(value: string): boolean {
  return isBareNumber(value) || looksLikeOpaqueId(value);
}

function isGreeting(value: string): boolean {
  return /^(hi|hello|hey)\b/iu.test(value);
}

/** True when the label is an unresolved id, not a title we found. */
export function isUnresolvedReason(label: string): boolean {
  return label.startsWith('Reason #');
}

function lookupRemovalTitle(token: string, catalog: readonly RemovalReasonRef[]): string | undefined {
  const byId = catalog.find((reason) => reason.id === token);
  const idTitle = byId?.title.trim();
  if (idTitle) return idTitle;

  // getSubredditRemovalReasons is ordered. A bare "1" is the first saved reason.
  // Only short integers are positions; a long digit string is an id we could not match.
  if (/^[1-9]\d{0,3}$/u.test(token)) {
    const index = Number(token);
    const byIndex = catalog[index - 1];
    const indexTitle = byIndex?.title.trim();
    if (indexTitle) return indexTitle;
  }
  return undefined;
}

/**
 * Removal reasons are often a second log row (`addremovalreason`).
 * Older rows put the title in `details`. New saved responses (the Removals
 * category) put a numeric id or 1-based list index there instead. That token
 * is resolved against the community's removal-reason list. A bare number is
 * never shown; an id that does not match becomes `Reason #<id>`.
 */
export function removalReasonText(
  action: DigestAction,
  catalog: readonly RemovalReasonRef[] = [],
): string | undefined {
  const details = meaningfulText(action.details);
  const description = meaningfulText(action.description);
  const descriptionLine = description ? firstLine(description) : '';

  if (details) {
    const fromDetails = lookupRemovalTitle(details, catalog);
    if (fromDetails) return clip(fromDetails, 80);
  }
  if (descriptionLine) {
    const fromDescription = lookupRemovalTitle(descriptionLine, catalog);
    if (fromDescription) return clip(fromDescription, 80);
  }

  if (details && !isIdToken(details) && !isGreeting(details)) return clip(details, 80);
  if (descriptionLine && !isIdToken(descriptionLine) && !isGreeting(descriptionLine)) {
    return clip(descriptionLine, 80);
  }

  const idToken = [details, descriptionLine].find((value): value is string => typeof value === 'string' && isIdToken(value));
  if (idToken) return `Reason #${idToken}`;
  return undefined;
}

function fallbackReason(action: DigestAction): string {
  const details = action.details?.trim().toLowerCase();
  if (
    action.type === 'spamlink' ||
    action.type === 'spamcomment' ||
    details === 'spam' ||
    details === 'confirm_spam'
  ) {
    return SPAM_REASON;
  }
  return NO_REASON;
}

function indexReasons(
  actions: DigestAction[],
  catalog: readonly RemovalReasonRef[],
): Map<string, ReasonCandidate[]> {
  const index = new Map<string, ReasonCandidate[]>();
  for (const action of actions) {
    if (action.type !== 'addremovalreason' || !action.targetId) continue;
    const label = removalReasonText(action, catalog);
    if (!label) continue;
    const list = index.get(action.targetId) ?? [];
    list.push({
      moderatorName: canonicalName(action.moderatorName).toLowerCase(),
      createdAtMs: action.createdAt.getTime(),
      label,
      used: false,
    });
    index.set(action.targetId, list);
  }
  return index;
}

function takeLinkedReason(action: DigestAction, index: Map<string, ReasonCandidate[]>): string | undefined {
  if (!action.targetId) return undefined;
  const list = index.get(action.targetId);
  if (!list) return undefined;
  const at = action.createdAt.getTime();
  const moderator = canonicalName(action.moderatorName).toLowerCase();
  let best: ReasonCandidate | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of list) {
    if (candidate.used) continue;
    const distance = Math.abs(candidate.createdAtMs - at);
    if (distance > REASON_MATCH_MS) continue;
    const score = (candidate.moderatorName === moderator ? 0 : 1_000_000_000) + distance;
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (!best) return undefined;
  best.used = true;
  return best.label;
}

function chooseReason(own: string | undefined, linked: string | undefined, action: DigestAction): string {
  if (own && !isUnresolvedReason(own)) return own;
  if (linked && !isUnresolvedReason(linked)) return linked;
  return own ?? linked ?? fallbackReason(action);
}

function toModRows(map: Map<string, Totals>, anonymize: boolean, automated: boolean): ModRow[] {
  const sorted = [...map.entries()].sort(
    (a, b) => b[1].current - a[1].current || b[1].prior - a[1].prior || a[0].localeCompare(b[0]),
  );
  return sorted.map(([name, totals], index) => ({
    label: anonymize && !automated ? modLabel(index) : name,
    current: totals.current,
    prior: anonymize && !automated ? null : totals.prior,
    automated,
  }));
}

function targetAuthor(action: DigestAction): string | undefined {
  if (!action.targetAuthor) return undefined;
  const name = canonicalName(action.targetAuthor);
  if (!name || name.toLowerCase() === '[deleted]') return undefined;
  return name;
}

export function buildDigest(input: DigestInput): DigestReport {
  const inWindow: { action: DigestAction; window: WindowName }[] = [];
  for (const action of input.actions) {
    const window = windowFor(action.createdAt, input.now);
    if (window) inWindow.push({ action, window });
  }

  const actionTotals = new Map<string, Totals>();
  const humanTotals = new Map<string, Totals>();
  const automatedTotals = new Map<string, Totals>();
  const postReasons = new Map<string, Totals>();
  const commentReasons = new Map<string, Totals>();
  const removalUsers = new Map<string, number>();
  const banUsers = new Map<string, number>();
  const postRemovals: Totals = { current: 0, prior: 0 };
  const commentRemovals: Totals = { current: 0, prior: 0 };
  let removalsWithReason = 0;
  let removalCount = 0;

  const catalog = input.removalReasons ?? [];
  const appAccounts = input.appAccounts ?? [];
  const reasonIndex = indexReasons(
    inWindow.map((entry) => entry.action),
    catalog,
  );
  const removals = inWindow
    .filter((entry) => REMOVAL_TYPES.has(entry.action.type))
    .sort((a, b) => a.action.createdAt.getTime() - b.action.createdAt.getTime());
  const removalReasons = new Map<string, string>();
  for (const entry of removals) {
    const own = removalReasonText(entry.action, catalog);
    const linked = takeLinkedReason(entry.action, reasonIndex);
    removalReasons.set(entry.action.id, chooseReason(own, linked, entry.action));
  }

  for (const entry of inWindow) {
    const { action, window } = entry;
    bump(actionTotals, actionLabel(action.type), window);
    const modName = canonicalName(action.moderatorName) || 'unknown';
    if (isAutomatedModerator(modName, appAccounts)) bump(automatedTotals, modName, window);
    else bump(humanTotals, modName, window);

    if (!REMOVAL_TYPES.has(action.type)) {
      if (window === 'current' && action.type === 'banuser') {
        const author = targetAuthor(action);
        if (author) bumpUser(banUsers, author);
      }
      continue;
    }

    const reason = removalReasons.get(action.id) ?? fallbackReason(action);
    const bucket = POST_REMOVAL_TYPES.has(action.type) ? postReasons : commentReasons;
    const totals = POST_REMOVAL_TYPES.has(action.type) ? postRemovals : commentRemovals;
    if (!POST_REMOVAL_TYPES.has(action.type) && !COMMENT_REMOVAL_TYPES.has(action.type)) continue;
    totals[window] += 1;
    bump(bucket, reason, window);
    if (window === 'current') {
      removalCount += 1;
      if (reason !== NO_REASON && reason !== SPAM_REASON) removalsWithReason += 1;
      const author = targetAuthor(action);
      if (author) bumpUser(removalUsers, author);
    }
  }

  const humanMods = toModRows(humanTotals, input.anonymizeMods, false);
  const automatedMods = toModRows(automatedTotals, false, true);

  return {
    subredditName: input.subredditName,
    generatedAt: input.now,
    windowStart: new Date(input.now.getTime() - WINDOW_MS),
    priorWindowStart: new Date(input.now.getTime() - WINDOW_MS * 2),
    anonymizeMods: input.anonymizeMods,
    modlogTruncated: input.modlogTruncated,
    modlogScanned: input.modlogScanned,
    totalCurrent: inWindow.filter((entry) => entry.window === 'current').length,
    totalPrior: inWindow.filter((entry) => entry.window === 'prior').length,
    actions: sortedCounts(actionTotals),
    postRemovals: { label: 'Posts', current: postRemovals.current, prior: postRemovals.prior },
    commentRemovals: { label: 'Comments', current: commentRemovals.current, prior: commentRemovals.prior },
    removalsWithReason,
    removalCount,
    postReasons: sortedCounts(postReasons),
    commentReasons: sortedCounts(commentReasons),
    humanMods,
    automatedMods,
    topRemovalUsers: sortedUsers(removalUsers),
    topBanUsers: sortedUsers(banUsers),
    modqueue: input.modqueue,
    modmail: input.modmail,
  };
}
