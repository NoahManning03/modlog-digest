import type { DigestReport } from './types.ts';

export type DigestRunReason = 'install' | 'schedule' | 'manual';

/**
 * Skip only a scheduled run, and only when every source was read completely.
 * A prior week with actions is a change, so that digest still sends.
 * Unread modmail counts are not used: that API is not limited to this community.
 */
export function shouldSkipQuietScheduledDigest(input: {
  reason: DigestRunReason;
  enabled: boolean;
  report: DigestReport;
  removalReasonsFailed: boolean;
}): boolean {
  if (!input.enabled || input.reason !== 'schedule') return false;
  if (input.removalReasonsFailed) return false;

  const { report } = input;
  if (report.modlogTruncated) return false;
  if (report.totalCurrent !== 0 || report.totalPrior !== 0) return false;

  const queue = report.modqueue;
  if (queue.status !== 'ok' || queue.truncated || queue.count !== 0) return false;

  const mail = report.modmail;
  if (mail.status !== 'ok' || mail.newTruncated || mail.newConversations !== 0) return false;
  // The unread call succeeded only when both counts are present. The counts
  // themselves are not a community total, so they do not decide emptiness.
  if (mail.unreadNew === null || mail.unreadInProgress === null) return false;

  return true;
}
