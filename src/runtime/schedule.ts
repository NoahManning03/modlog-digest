import { ScheduledActionManager, redis, scheduler, type ScheduledCronJob, type ScheduledJob } from '@devvit/web/server';
import { weeklyCron } from '../digest/settings.ts';
import { APPLY_SCHEDULE_JOB, KEYS, WEEKLY_JOB } from './keys.ts';
import { acquireLock } from './lock.ts';
import { readDigestSettings } from './settings.ts';

function isWeeklyCron(job: ScheduledJob | ScheduledCronJob): job is ScheduledCronJob {
  return job.name === WEEKLY_JOB && 'cron' in job;
}

export async function ensureWeeklySchedule(override?: { day?: number; hour?: number }): Promise<void> {
  const saved = await readDigestSettings();
  const day = override?.day ?? saved.day;
  const hour = override?.hour ?? saved.hour;
  const cron = weeklyCron(day, hour);
  const jobs = await scheduler.listJobs([ScheduledActionManager.USER]);
  const weekly = jobs.filter(isWeeklyCron);
  const matching = weekly.filter((job) => job.cron === cron);
  const stale = weekly.filter((job) => job.cron !== cron);

  for (const job of stale) {
    try {
      await scheduler.cancelJob(job.id);
    } catch (error) {
      console.error('Could not cancel a previous digest schedule', error instanceof Error ? error.message : 'unknown');
    }
  }

  const keep = matching[0];
  if (keep) {
    await redis.set(KEYS.jobId, keep.id);
    await redis.set(KEYS.cron, cron);
    for (const extra of matching.slice(1)) {
      try {
        await scheduler.cancelJob(extra.id);
      } catch (error) {
        console.error('Could not cancel a duplicate digest schedule', error instanceof Error ? error.message : 'unknown');
      }
    }
    return;
  }

  const id = await scheduler.runJob({
    name: WEEKLY_JOB,
    cron,
    data: { v: 1 },
  });
  await redis.set(KEYS.jobId, id);
  await redis.set(KEYS.cron, cron);
}

/**
 * Apply the saved day and hour. A short delayed job reads settings again after
 * the settings form finishes saving both fields.
 */
export async function requestScheduleUpdate(override?: { day?: number; hour?: number }): Promise<void> {
  await ensureWeeklySchedule(override);
  const locked = await acquireLock(KEYS.reconcileLock, 30_000);
  if (!locked) return;
  try {
    await scheduler.runJob({
      name: APPLY_SCHEDULE_JOB,
      runAt: new Date(Date.now() + 20_000),
      data: {},
    });
  } catch (error) {
    console.error('Could not queue a schedule refresh', error instanceof Error ? error.message : 'unknown');
  }
}
