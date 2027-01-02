import { serve } from '@hono/node-server';
import {
  context,
  createServer,
  getServerPort,
  redis,
  scheduler,
} from '@devvit/web/server';
import type {
  FormRequest,
  MenuItemRequest,
  SettingsValidationRequest,
  SettingsValidationResponse,
  UiResponse,
} from '@devvit/web/shared';
import type { OnAppInstallRequest, OnAppUpgradeRequest, TriggerResponse } from '@devvit/web/shared';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import { Hono } from 'hono';
import {
  PREVIEW_BUSY_TOAST,
  PREVIEW_FORM_NAME,
  PreviewTimeoutError,
  previewForm,
  previewText,
  withPreviewTimeout,
} from './digest/preview.ts';
import { validateDigestDay, validateDigestHour } from './digest/settings.ts';
import { GENERATE_DIGEST_JOB, KEYS } from './runtime/keys.ts';
import { acquireLock } from './runtime/lock.ts';
import { moderatorCheck } from './runtime/moderators.ts';
import { buildDigestMessage, runDigest } from './runtime/run.ts';
import { readDigestSettings } from './runtime/settings.ts';
import { ensureWeeklySchedule, requestScheduleUpdate } from './runtime/schedule.ts';

const app = new Hono();

app.post('/internal/triggers/on-app-install', async (c) => {
  const body = await c.req.json<OnAppInstallRequest>();
  const name = body.subreddit?.name ?? context.subredditName;
  console.log(`Modlog Digest installed on r/${name}`);

  const already = await redis.get(KEYS.installDone);
  if (already === 'done') {
    try {
      await ensureWeeklySchedule();
    } catch (error) {
      console.error('Install schedule refresh failed', error instanceof Error ? error.message : 'unknown');
    }
    return c.json<TriggerResponse>({});
  }

  const locked = await acquireLock(KEYS.installLock, 10 * 60 * 1000);
  if (!locked) return c.json<TriggerResponse>({});

  const result = await runDigest('install');
  if (result.ok) {
    await redis.set(KEYS.installDone, 'done');
    return c.json<TriggerResponse>({});
  }
  await redis.del(KEYS.installLock);
  return c.json<TriggerResponse>({}, 500);
});

app.post('/internal/triggers/on-app-upgrade', async (c) => {
  await c.req.json<OnAppUpgradeRequest>();
  try {
    await ensureWeeklySchedule();
  } catch (error) {
    console.error('Upgrade schedule refresh failed', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<TriggerResponse>({});
});

app.post('/internal/menu/generate-digest', async (c) => {
  const request = await c.req.json<MenuItemRequest>();
  console.log(`Manual digest requested from ${request.location}`);
  const settings = await readDigestSettings();
  const destination = settings.delivery === 'notification' ? 'modmail notifications' : 'Mod Discussions';
  try {
    // The menu request times out if it waits for the mod log and modmail send.
    // Ack with a toast and build the digest on a one-off job.
    await scheduler.runJob({
      name: GENERATE_DIGEST_JOB,
      runAt: new Date(Date.now() + 1500),
      data: { source: 'menu' },
    });
    return c.json<UiResponse>({
      showToast: {
        text: `Digest is on its way to ${destination}`,
        appearance: 'success',
      },
    });
  } catch (error) {
    console.error('Could not start a manual digest', error instanceof Error ? error.message : 'unknown');
    return c.json<UiResponse>({
      showToast: {
        text: 'Could not start the digest. Try again in a minute.',
        appearance: 'neutral',
      },
    });
  }
});

app.post('/internal/menu/preview-digest', async (c) => {
  await c.req.json<MenuItemRequest>();
  if (!(await moderatorCheck())) {
    return c.json<UiResponse>({
      showToast: { text: 'Only moderators can preview the mod digest.', appearance: 'neutral' },
    });
  }
  try {
    const built = await withPreviewTimeout(buildDigestMessage());
    const text = previewText(built.report, built.settings);
    return c.json<UiResponse>({
      showForm: {
        name: PREVIEW_FORM_NAME,
        form: previewForm(text),
      },
    });
  } catch (error) {
    if (error instanceof PreviewTimeoutError) {
      return c.json<UiResponse>({
        showToast: { text: PREVIEW_BUSY_TOAST, appearance: 'neutral' },
      });
    }
    console.error('Could not build a digest preview', error instanceof Error ? error.message : 'unknown');
    return c.json<UiResponse>({
      showToast: { text: 'Could not build the preview. Try again in a minute.', appearance: 'neutral' },
    });
  }
});

app.post('/internal/form/digest-preview', async (c) => {
  await c.req.json<FormRequest<{ preview?: string }>>();
  if (!(await moderatorCheck())) {
    return c.json<UiResponse>({
      showToast: { text: 'Only moderators can preview the mod digest.', appearance: 'neutral' },
    });
  }
  return c.json<UiResponse>({
    showToast: { text: 'Preview closed. Nothing was sent.', appearance: 'neutral' },
  });
});

app.post('/internal/scheduler/generate-digest', async (c) => {
  await c.req.json<TaskRequest>();
  await runDigest('manual');
  return c.json<TaskResponse>({});
});

app.post('/internal/scheduler/weekly-digest', async (c) => {
  await c.req.json<TaskRequest>();
  await runDigest('schedule');
  return c.json<TaskResponse>({});
});

app.post('/internal/scheduler/apply-schedule', async (c) => {
  await c.req.json<TaskRequest>();
  try {
    await ensureWeeklySchedule();
  } catch (error) {
    console.error('Delayed schedule refresh failed', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<TaskResponse>({});
});

app.post('/internal/settings/validate-day', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<string | string[]>>();
  const parsed = validateDigestDay(value);
  if ('error' in parsed) {
    return c.json<SettingsValidationResponse>({ success: false, error: parsed.error });
  }
  try {
    await requestScheduleUpdate({ day: parsed.day });
  } catch (error) {
    console.error('Could not apply the new digest day yet', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<SettingsValidationResponse>({ success: true });
});

app.post('/internal/settings/validate-hour', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<string | string[]>>();
  const parsed = validateDigestHour(value);
  if ('error' in parsed) {
    return c.json<SettingsValidationResponse>({ success: false, error: parsed.error });
  }
  try {
    await requestScheduleUpdate({ hour: parsed.hour });
  } catch (error) {
    console.error('Could not apply the new digest hour yet', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<SettingsValidationResponse>({ success: true });
});

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
