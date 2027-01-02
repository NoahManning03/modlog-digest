import { formatDigest } from './format.ts';
import { dayName, type DigestSettings } from './settings.ts';
import type { DigestReport } from './types.ts';

/** Keep the preview inside a form field, below the modmail body limit. */
export const PREVIEW_LIMIT = 8000;

export const PREVIEW_FORM_NAME = 'digestPreview';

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

export function previewText(report: DigestReport, settings: DigestSettings, limit = PREVIEW_LIMIT): string {
  const intro = previewIntro(settings);
  const budget = Math.max(500, limit - intro.length - 2);
  const digest = formatDigest(report, {
    maxChars: budget,
    shortenedNote: '_Some rows were shortened to fit this preview._',
    truncationNote: '\n\n_Preview shortened to fit this form._',
  });
  const text = `${intro}\n\n${digest}`;
  if (text.length <= limit) return text;
  const note = '\n\n_Preview shortened to fit this form._';
  return text.slice(0, Math.max(0, limit - note.length)) + note;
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
