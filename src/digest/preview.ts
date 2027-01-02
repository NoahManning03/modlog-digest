import { formatDigest } from './format.ts';
import { dayName, type DigestSettings } from './settings.ts';
import type { DigestReport } from './types.ts';

/** Keep the preview inside a form field, below the modmail body limit. */
export const PREVIEW_LIMIT = 8000;

export const PREVIEW_FORM_NAME = 'digestPreview';

/** Stay under the Devvit menu request timeout. */
export const PREVIEW_TIMEOUT_MS = 20_000;

export const PREVIEW_BUSY_TOAST =
  'This community is too busy to preview quickly. Use Generate mod digest now to get the full digest in modmail.';

const PREVIEW_CUT_NOTE = '_Preview shortened to fit this form._';

export class PreviewTimeoutError extends Error {
  constructor() {
    super('Preview collection timed out');
    this.name = 'PreviewTimeoutError';
  }
}

export function previewIntro(settings: DigestSettings): string {
  const delivery =
    settings.delivery === 'notification' ? 'modmail notification' : 'Mod Discussion (mods only)';
  const hour = String(settings.hour).padStart(2, '0');
  return [
    'Preview only. Nothing was sent, and the weekly schedule was not changed.',
    `Delivery: ${delivery}.`,
    `Weekly schedule: ${dayName(settings.day)} at ${hour}:00 UTC.`,
  ].join('\n');
}

/** Incomplete and unavailable lines that a hard cut must not drop. */
export function previewWarnings(report: DigestReport): string[] {
  const lines: string[] = [];
  if (report.modlogTruncated) {
    lines.push('The mod log scan stopped early, so these counts may be incomplete.');
    if (report.actions.length === 0) lines.push('No mod log actions found (scan incomplete).');
    if (report.removalCount === 0) lines.push('No post or comment removals found (scan incomplete).');
    if (report.humanMods.length === 0) lines.push('No human moderator actions found (scan incomplete).');
    if (report.automatedMods.length === 0) {
      lines.push('No AutoModerator, app, or platform actions found (scan incomplete).');
    }
    if (report.topRemovalUsers.length === 0) lines.push('No removals with an author found (scan incomplete).');
    if (report.topBanUsers.length === 0) lines.push('No bans found (scan incomplete).');
  }

  const queue = report.modqueue;
  if (queue.status !== 'ok') {
    lines.push('Mod queue: unavailable right now.');
  } else if (queue.truncated && queue.count === 0) {
    lines.push('No items found in the mod queue. This section may be incomplete.');
  } else if (queue.truncated) {
    lines.push('The mod queue scan stopped early, so this count may be incomplete.');
  }

  const mail = report.modmail;
  if (mail.status === 'unavailable') {
    lines.push('Modmail counts: unavailable right now.');
  } else {
    if (mail.newConversations === null) {
      lines.push('New modmail folder: unavailable right now.');
    } else if (mail.newTruncated) {
      lines.push(
        `New conversations in this community's New folder: ${mail.newConversations} or more. This count may be incomplete.`,
      );
    }
    if (mail.unreadNew === null && mail.unreadInProgress === null) {
      lines.push('App-account unread counts: unavailable right now.');
    } else {
      if (mail.unreadNew === null) lines.push('App-account unread new count: unavailable right now.');
      if (mail.unreadInProgress === null) {
        lines.push('App-account unread in-progress count: unavailable right now.');
      }
    }
  }
  return lines;
}

function formatPreviewDigest(report: DigestReport, maxChars: number): string {
  return formatDigest(report, {
    maxChars,
    shortenedNote: '_Some rows were shortened to fit this preview._',
    truncationNote: `\n\n${PREVIEW_CUT_NOTE}`,
  });
}

export function previewText(report: DigestReport, settings: DigestSettings, limit = PREVIEW_LIMIT): string {
  const intro = previewIntro(settings);
  const budget = Math.max(500, limit - intro.length - 2);
  const digest = formatPreviewDigest(report, budget);
  const text = `${intro}\n\n${digest}`;
  if (text.length <= limit && !digest.includes(PREVIEW_CUT_NOTE)) return text;

  const warnings = previewWarnings(report);
  const warningBlock = warnings.length > 0 ? `${warnings.join('\n')}\n\n` : '';
  const prefix = `${intro}\n\n${warningBlock}${PREVIEW_CUT_NOTE}\n\n`;
  if (prefix.length >= limit) return prefix.slice(0, limit);
  const room = limit - prefix.length;
  const body = formatPreviewDigest(report, room);
  const clipped = body.length <= room ? body : body.slice(0, room);
  return `${prefix}${clipped}`;
}

/**
 * Stop waiting for preview collection before the menu request times out.
 * The underlying read is not cancelled, and it still must not send or write state.
 */
export async function withPreviewTimeout<T>(work: Promise<T>, ms = PREVIEW_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PreviewTimeoutError()), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    void work.catch(() => undefined);
  }
}

export function previewForm(text: string): {
  title: string;
  description: string;
  acceptLabel: string;
  cancelLabel: string;
  fields: {
    type: 'paragraph';
    name: string;
    label: string;
    disabled: true;
    defaultValue: string;
    lineHeight: number;
  }[];
} {
  return {
    title: 'Mod digest preview',
    description: 'Shown only to you. Closing this preview does not send a digest.',
    acceptLabel: 'Close',
    cancelLabel: 'Close',
    fields: [
      {
        type: 'paragraph',
        name: 'preview',
        label: 'Current digest',
        disabled: true,
        defaultValue: text,
        lineHeight: 20,
      },
    ],
  };
}
