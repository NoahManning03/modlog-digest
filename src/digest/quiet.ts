import type { DigestReport } from './types.ts';

export type DigestRunReason = 'install' | 'schedule' | 'manual';

/**
 * A scheduled run is not skipped. The mod-queue parser turns a missing
 * response into an empty list and drops children it cannot parse, so a zero
 * queue count is not proof the queue is empty.
 * The other checks stay so a failed read, a real action, or new modmail also
 * refuses the skip if a confirmed queue read becomes possible later.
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
  // A stored row outside both weeks is not the 14-day boundary item. That
  // boundary row is not stored. Anything else that was scanned still sends.
  if (report.modlogScanned > 0) return false;

  const queue = report.modqueue;
  if (queue.status !== 'ok' || queue.truncated || queue.count !== 0) return false;

  const mail = report.modmail;
  if (mail.status !== 'ok' || mail.newTruncated || mail.newConversations !== 0) return false;
  // The unread call succeeded only when both counts are present. The counts
  // themselves are not a community total, so they do not decide emptiness.
  if (mail.unreadNew === null || mail.unreadInProgress === null) return false;

  // parseListing uses `listing.data?.children ?? []` and drops a child it
  // cannot parse. A missing response looks like an empty queue.
  return false;
}
