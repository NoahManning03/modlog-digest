import { context, reddit, redis } from '@devvit/web/server';
import { buildDigest } from '../digest/aggregate.ts';
import { digestSubject, formatDigest } from '../digest/format.ts';
import { shouldSkipQuietScheduledDigest } from '../digest/quiet.ts';
import { WINDOW_MS } from '../digest/types.ts';
import { currentAppAccounts } from './accounts.ts';
import { collectModlog, collectModmail, collectQueue, collectRemovalReasons } from './collect.ts';
import { KEYS } from './keys.ts';
import { ensureWeeklySchedule } from './schedule.ts';
import { readDigestSettings } from './settings.ts';

export type DigestRunResult = {
  ok: boolean;
  message: string;
};

const SCHEDULE_DEDUPE_MS = 10 * 60 * 1000;

async function recentlySent(): Promise<boolean> {
  const last = await redis.get(KEYS.lastRunAt);
  if (!last) return false;
  const at = Date.parse(last);
  if (Number.isNaN(at)) return false;
  const age = Date.now() - at;
  return age >= 0 && age < SCHEDULE_DEDUPE_MS;
}

export async function runDigest(reason: 'install' | 'schedule' | 'manual'): Promise<DigestRunResult> {
  const subredditName = context.subredditName;
  if (!subredditName) {
    return { ok: false, message: 'This action has to run inside a community.' };
  }

  try {
    await ensureWeeklySchedule();
  } catch (error) {
    console.error('Could not confirm the weekly schedule', error instanceof Error ? error.message : 'unknown');
  }

  if (reason === 'schedule' && (await recentlySent())) {
    console.log('Skipped a duplicate scheduled digest');
    return { ok: true, message: 'Digest already sent.' };
  }

  const now = new Date();
  const settings = await readDigestSettings();
  try {
    const [modlog, modqueue, modmail, removalReasonResult] = await Promise.all([
      collectModlog(subredditName, new Date(now.getTime() - WINDOW_MS * 2)),
      collectQueue(subredditName),
      collectModmail(subredditName),
      collectRemovalReasons(subredditName),
    ]);
    const report = buildDigest({
      subredditName,
      now,
      actions: modlog.actions,
      anonymizeMods: settings.anonymizeMods,
      modlogTruncated: modlog.truncated,
      modlogScanned: modlog.actions.length,
      modqueue,
      modmail,
      removalReasons: removalReasonResult.reasons,
      appAccounts: currentAppAccounts(),
    });
    if (
      shouldSkipQuietScheduledDigest({
        reason,
        enabled: settings.skipQuietWeeks,
        report,
        removalReasonsFailed: removalReasonResult.failed,
      })
    ) {
      console.log('Skipped a quiet scheduled digest');
      return { ok: true, message: 'Scheduled digest skipped because the past week was quiet.' };
    }
    const subject = digestSubject(subredditName, now);
    const bodyMarkdown = formatDigest(report);
    const subredditId = context.subredditId;
    if (settings.delivery === 'notification') {
      await reddit.modMail.createModNotification({ subject, bodyMarkdown, subredditId });
    } else {
      await reddit.modMail.createModDiscussionConversation({ subject, bodyMarkdown, subredditId });
    }
    await redis.set(KEYS.lastRunAt, now.toISOString());
    await redis.set(KEYS.lastRunOk, '1');
    console.log(
      `Digest sent (${reason}) actions=${report.totalCurrent} queue=${modqueue.count} delivery=${settings.delivery}`,
    );
    const destination = settings.delivery === 'notification' ? 'a modmail notification' : 'Mod Discussions';
    return { ok: true, message: `Mod digest sent to ${destination}.` };
  } catch (error) {
    await redis.set(KEYS.lastRunOk, '0');
    console.error('Digest failed', error instanceof Error ? error.message : 'unknown');
    return { ok: false, message: 'Could not send the mod digest. Try again in a minute.' };
  }
}
