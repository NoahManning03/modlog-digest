import { context, reddit, redis } from '@devvit/web/server';
import { buildDigest } from '../digest/aggregate.ts';
import { digestSubject, formatDigest } from '../digest/format.ts';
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

export type BuiltDigest = {
  settings: Awaited<ReturnType<typeof readDigestSettings>>;
  report: ReturnType<typeof buildDigest>;
  subject: string;
  bodyMarkdown: string;
  queueCount: number;
};

/**
 * Read the current settings and build the digest text.
 * Does not send modmail, write the last-run keys, or touch the schedule.
 */
export async function buildDigestMessage(): Promise<BuiltDigest> {
  const subredditName = context.subredditName;
  if (!subredditName) throw new Error('This action has to run inside a community.');

  const now = new Date();
  const settings = await readDigestSettings();
  const [modlog, modqueue, modmail, removalReasons] = await Promise.all([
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
    removalReasons,
    appAccounts: currentAppAccounts(),
  });
  return {
    settings,
    report,
    subject: digestSubject(subredditName, now),
    bodyMarkdown: formatDigest(report),
    queueCount: modqueue.count,
  };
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

  try {
    const built = await buildDigestMessage();
    const { settings, report, subject, bodyMarkdown } = built;
    const subredditId = context.subredditId;
    if (settings.delivery === 'notification') {
      await reddit.modMail.createModNotification({ subject, bodyMarkdown, subredditId });
    } else {
      await reddit.modMail.createModDiscussionConversation({ subject, bodyMarkdown, subredditId });
    }
    await redis.set(KEYS.lastRunAt, report.generatedAt.toISOString());
    await redis.set(KEYS.lastRunOk, '1');
    console.log(
      `Digest sent (${reason}) actions=${report.totalCurrent} queue=${built.queueCount} delivery=${settings.delivery}`,
    );
    const destination = settings.delivery === 'notification' ? 'a modmail notification' : 'Mod Discussions';
    return { ok: true, message: `Mod digest sent to ${destination}.` };
  } catch (error) {
    await redis.set(KEYS.lastRunOk, '0');
    console.error('Digest failed', error instanceof Error ? error.message : 'unknown');
    return { ok: false, message: 'Could not send the mod digest. Try again in a minute.' };
  }
}
