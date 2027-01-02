import { dayName } from './settings.ts';
import { MODMAIL_BODY_LIMIT, NO_REASON, SPAM_REASON, type CountRow, type DigestReport, type ModRow } from './types.ts';

export type FormatOptions = {
  maxChars?: number;
  /** Replaces the default modmail note when rows are dropped to fit. */
  shortenedNote?: string;
  /** Replaces the default modmail note when the body is cut to fit. */
  truncationNote?: string;
};

type DisplayLimits = {
  reasons: number;
  mods: number;
  users: number;
};

function utcStamp(date: Date): string {
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/u, ' UTC');
}

function delta(current: number, prior: number): string {
  const change = current - prior;
  if (change === 0) return 'no change vs prior week';
  const sign = change > 0 ? '+' : '';
  return `${sign}${change} vs prior week`;
}

function countLine(label: string, row: CountRow): string {
  return `- ${inline(label)}: ${row.current} (${delta(row.current, row.prior)})`;
}

function inline(text: string): string {
  const cleaned = text.replace(/`/gu, "'").replace(/\s+/gu, ' ').trim();
  return `\`${cleaned}\``;
}

function formatAge(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function takeRows(rows: CountRow[], limit: number): { shown: CountRow[]; hidden: number } {
  if (rows.length <= limit) return { shown: rows, hidden: 0 };
  return { shown: rows.slice(0, limit), hidden: rows.length - limit };
}

function modLine(row: ModRow): string {
  if (row.prior === null) return `- ${inline(row.label)}: ${row.current}`;
  return `- ${inline(row.label)}: ${row.current} (${delta(row.current, row.prior)})`;
}

function render(report: DigestReport, limits: DisplayLimits, shortened: boolean, shortenedNote: string): string {
  const lines: string[] = [
    `**Mod digest** for ${inline(`r/${report.subredditName}`)}`,
    `Generated ${utcStamp(report.generatedAt)}`,
    `This week: ${utcStamp(report.windowStart)} to ${utcStamp(report.generatedAt)}`,
    `Compared with the previous 7 days (from ${utcStamp(report.priorWindowStart)}).`,
    '',
    '### Actions',
    `${report.totalCurrent} this week (${delta(report.totalCurrent, report.totalPrior)}).`,
  ];

  if (report.actions.length === 0) {
    lines.push(
      report.modlogTruncated
        ? 'No mod log actions found (scan incomplete).'
        : 'No mod log actions in the last 14 days.',
    );
  } else {
    const actions = takeRows(report.actions, 20);
    for (const row of actions.shown) lines.push(countLine(row.label, row));
    if (actions.hidden > 0) lines.push(`- and ${actions.hidden} more action types`);
  }
  if (report.modlogTruncated) {
    lines.push('The mod log scan stopped early, so these counts may be incomplete.');
  }

  lines.push('', '### Removals', `Posts: ${report.postRemovals.current} (${delta(report.postRemovals.current, report.postRemovals.prior)})`);
  lines.push(`Comments: ${report.commentRemovals.current} (${delta(report.commentRemovals.current, report.commentRemovals.prior)})`);
  if (report.removalCount === 0) {
    lines.push(
      report.modlogTruncated
        ? 'No post or comment removals found (scan incomplete).'
        : 'No post or comment removals this week.',
    );
  } else {
    lines.push(
      '',
      `A removal reason was found for ${report.removalsWithReason} of ${report.removalCount} removals this week. Saved removal reasons are matched by id or by their place in this community's removal-reason list. An id that cannot be matched is shown as Reason #id. Otherwise the row is grouped as ${inline(NO_REASON)} or ${inline(SPAM_REASON)}.`,
    );
    lines.push('', 'Posts by reason:');
    lines.push(...reasonLines(report.postReasons, limits.reasons));
    lines.push('', 'Comments by reason:');
    lines.push(...reasonLines(report.commentReasons, limits.reasons));
  }

  lines.push('', '### Moderator workload');
  if (report.anonymizeMods) {
    lines.push(
      'Human moderator names are hidden. Mod A, Mod B, and so on apply to this message only and are not stable from week to week, so week-over-week deltas are omitted.',
    );
  }
  if (report.humanMods.length === 0) {
    lines.push(
      report.modlogTruncated
        ? 'No human moderator actions found (scan incomplete).'
        : 'No human moderator actions in the last 14 days.',
    );
  } else {
    lines.push('Human moderators:');
    const mods = report.humanMods.slice(0, limits.mods);
    for (const row of mods) lines.push(modLine(row));
    const hidden = report.humanMods.length - mods.length;
    if (hidden > 0) lines.push(`- and ${hidden} more moderators`);
  }
  lines.push('', 'Automated and platform accounts are listed separately and are not anonymized:');
  if (report.automatedMods.length === 0) {
    lines.push(
      report.modlogTruncated
        ? 'No AutoModerator, app, or platform actions found (scan incomplete).'
        : 'No AutoModerator, app, or platform actions in the last 14 days.',
    );
  } else {
    for (const row of report.automatedMods) lines.push(modLine(row));
  }

  lines.push('', '### Accounts with the most removals');
  lines.push(
    ...userLines(
      report.topRemovalUsers,
      limits.users,
      report.modlogTruncated
        ? 'No removals with an author found (scan incomplete).'
        : 'No removals with an author on the log this week.',
    ),
  );
  lines.push('', '### Accounts with the most bans');
  lines.push(
    ...userLines(
      report.topBanUsers,
      limits.users,
      report.modlogTruncated ? 'No bans found (scan incomplete).' : 'No bans this week.',
    ),
  );

  lines.push('', '### Mod queue', queueSection(report));
  lines.push('', '### Modmail', ...modmailSection(report));
  if (shortened) lines.push('', shortenedNote);
  lines.push(
    '',
    '_Sent only to moderators. This app does not store the digest text or the usernames in it._',
  );
  return lines.join('\n');
}

function reasonLines(rows: CountRow[], limit: number): string[] {
  if (rows.length === 0) return ['- none'];
  const taken = takeRows(rows, limit);
  const lines = taken.shown.map((row) => countLine(row.label, row));
  if (taken.hidden > 0) lines.push(`- and ${taken.hidden} more reasons`);
  return lines;
}

function userLines(rows: { username: string; count: number }[], limit: number, empty: string): string[] {
  if (rows.length === 0) return [empty];
  const shown = rows.slice(0, limit);
  const lines = shown.map((row) => `- ${inline(`u/${row.username}`)}: ${row.count}`);
  const hidden = rows.length - shown.length;
  if (hidden > 0) lines.push(`- and ${hidden} more accounts`);
  return lines;
}

function queueSection(report: DigestReport): string {
  const queue = report.modqueue;
  if (queue.status !== 'ok') return 'Mod queue: unavailable right now.';
  if (queue.truncated && queue.count === 0) {
    return 'No items found in the mod queue. This section may be incomplete.';
  }
  if (queue.count === 0) return 'No items found in the mod queue.';
  const oldest =
    queue.oldestCreatedAt === null
      ? 'The oldest item did not include a timestamp.'
      : `Oldest item in the fetched set has been waiting ${formatAge(queue.oldestCreatedAt, report.generatedAt)}.`;
  const cap = queue.truncated
    ? ` At least ${queue.count} items; the scan stopped early, so an older item may still be in the queue. This count may be incomplete.`
    : '';
  return `${queue.count} item${queue.count === 1 ? '' : 's'}. ${oldest}${cap}`;
}

function modmailSection(report: DigestReport): string[] {
  const mail = report.modmail;
  if (mail.status === 'unavailable') {
    return ['Modmail counts: unavailable right now.'];
  }
  const lines: string[] = [];
  if (mail.newConversations === null) {
    lines.push('New modmail folder: unavailable right now.');
  } else if (mail.newTruncated) {
    lines.push(
      `New conversations in this community's New folder: ${mail.newConversations} or more. This count may be incomplete. That folder is the shared unanswered queue, not a personal unread count.`,
    );
  } else {
    lines.push(
      `New conversations in this community's New folder: ${mail.newConversations}. That folder is the shared unanswered queue, not a personal unread count.`,
    );
  }
  if (mail.unreadNew === null && mail.unreadInProgress === null) {
    lines.push('App-account unread counts: unavailable right now.');
  } else {
    const fresh = mail.unreadNew === null ? 'unavailable' : String(mail.unreadNew);
    const progress = mail.unreadInProgress === null ? 'unavailable' : String(mail.unreadInProgress);
    lines.push(
      `Unread counts reported for this app account: new ${fresh}, in progress ${progress}. The unread API is not filtered by subreddit and is not each moderator's personal inbox.`,
    );
  }
  return lines;
}

export function formatDigest(report: DigestReport, options: FormatOptions = {}): string {
  const maxChars = options.maxChars ?? MODMAIL_BODY_LIMIT;
  const shortenedNote = options.shortenedNote ?? '_Some rows were shortened to fit modmail._';
  const truncationNote = options.truncationNote ?? '\n\n_Truncated to fit modmail._';
  const limits: DisplayLimits = { reasons: 8, mods: 12, users: 8 };
  let shortened = false;
  let text = render(report, limits, shortened, shortenedNote);
  while (text.length > maxChars && (limits.reasons > 3 || limits.mods > 3 || limits.users > 3)) {
    shortened = true;
    if (limits.users > 3) limits.users -= 1;
    else if (limits.reasons > 3) limits.reasons -= 1;
    else limits.mods -= 1;
    text = render(report, limits, shortened, shortenedNote);
  }
  if (text.length > maxChars) {
    return text.slice(0, Math.max(0, maxChars - truncationNote.length)) + truncationNote;
  }
  return text;
}

export function digestSubject(subredditName: string, now: Date): string {
  const day = now.toISOString().slice(0, 10);
  const weekday = dayName(now.getUTCDay());
  const subject = `r/${subredditName} mod digest · ${weekday} ${day}`;
  return subject.length <= 100 ? subject : `${subject.slice(0, 97)}...`;
}
