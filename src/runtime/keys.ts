export const WEEKLY_JOB = 'weekly-digest';
export const APPLY_SCHEDULE_JOB = 'apply-schedule';

export const KEYS = {
  jobId: 'digest:jobId',
  cron: 'digest:cron',
  lastRunAt: 'digest:lastRunAt',
  lastRunOk: 'digest:lastRunOk',
  installDone: 'digest:installDone',
  installLock: 'digest:installLock',
  reconcileLock: 'digest:reconcileLock',
} as const;
