import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDigest } from './aggregate.ts';
import {
  PREVIEW_LIMIT,
  PreviewTimeoutError,
  previewForm,
  previewIntro,
  previewText,
  previewWarnings,
  withPreviewTimeout,
} from './preview.ts';
import { moderatorCheck } from '../runtime/moderators.ts';
import type { DigestAction, DigestInput } from './types.ts';

const NOW = new Date('2026-12-08T14:00:00.000Z');

function hoursAgo(hours: number): Date {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1000);
}

function input(actions: DigestAction[], overrides: Partial<DigestInput> = {}): DigestInput {
  return {
    subredditName: 'example',
    now: NOW,
    actions,
    anonymizeMods: false,
    modlogTruncated: false,
    modlogScanned: actions.length,
    modqueue: { status: 'ok', count: 2, oldestCreatedAt: hoursAgo(50), truncated: false },
    modmail: {
      status: 'ok',
      newConversations: 3,
      newTruncated: false,
      unreadNew: 4,
      unreadInProgress: 1,
    },
    ...overrides,
  };
}

const settings = {
  day: 1,
  hour: 14,
  delivery: 'discussion' as const,
  anonymizeMods: false,
};

describe('digest preview', () => {
  it('states the configured delivery and weekly schedule in UTC', () => {
    assert.equal(
      previewIntro({ day: 0, hour: 0, delivery: 'notification', anonymizeMods: false }),
      [
        'Preview only. Nothing was sent, and the weekly schedule was not changed.',
        'Delivery: modmail notification.',
        'Weekly schedule: Sunday at 00:00 UTC.',
      ].join('\n'),
    );
    assert.match(previewIntro(settings), /Delivery: Mod Discussion \(mods only\)\./);
    assert.match(previewIntro(settings), /Weekly schedule: Monday at 14:00 UTC\./);
  });

  it('keeps anonymized moderator names and incomplete-read warnings', () => {
    const report = buildDigest(
      input(
        [
          {
            id: 'one',
            type: 'removelink',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_a',
            targetAuthor: 'spammer',
            details: 'Rule 1',
            targetKind: 'post',
          },
        ],
        {
          anonymizeMods: true,
          modlogTruncated: true,
          modqueue: { status: 'ok', count: 0, oldestCreatedAt: null, truncated: true },
          modmail: {
            status: 'ok',
            newConversations: 0,
            newTruncated: true,
            unreadNew: 0,
            unreadInProgress: 0,
          },
        },
      ),
    );
    const text = previewText(report, { ...settings, anonymizeMods: true });
    assert.match(text, /Preview only\. Nothing was sent/);
    assert.match(text, /Mod A/);
    assert.equal(text.includes('alice'), false);
    assert.match(text, /The mod log scan stopped early, so these counts may be incomplete\./);
    assert.match(text, /No items found in the mod queue\. This section may be incomplete\./);
    assert.match(text, /This count may be incomplete\./);
    assert.equal(text.includes('Digest sent'), false);
  });

  it('shortens a long preview and says that it was shortened', () => {
    const actions: DigestAction[] = [];
    for (let index = 0; index < 40; index += 1) {
      actions.push({
        id: `r${index}`,
        type: 'removelink',
        moderatorName: `mod${index}`,
        createdAt: hoursAgo(1),
        targetId: `t3_${index}`,
        targetAuthor: `user${index}`,
        details: `Rule ${index} ${'x'.repeat(80)}`,
        targetKind: 'post',
      });
    }
    const text = previewText(buildDigest(input(actions)), settings, 900);
    assert.ok(text.length <= 900);
    assert.match(text, /shortened to fit this preview|Preview shortened to fit this form/);
    assert.equal(text.includes('fit modmail'), false);
    assert.ok(PREVIEW_LIMIT < 9000);
  });

  it('keeps incomplete and unavailable warnings when a preview is cut', () => {
    const actions: DigestAction[] = [];
    for (let index = 0; index < 40; index += 1) {
      actions.push({
        id: `r${index}`,
        type: 'removelink',
        moderatorName: `mod${index}`,
        createdAt: hoursAgo(1),
        targetId: `t3_${index}`,
        targetAuthor: `user${index}`,
        details: `Rule ${index} ${'x'.repeat(80)}`,
        targetKind: 'post',
      });
    }
    const report = buildDigest(
      input(actions, {
        modlogTruncated: true,
        modqueue: { status: 'unavailable', count: 0, oldestCreatedAt: null, truncated: false },
        modmail: {
          status: 'partial',
          newConversations: 0,
          newTruncated: true,
          unreadNew: null,
          unreadInProgress: null,
        },
      }),
    );
    const warnings = previewWarnings(report);
    assert.ok(warnings.some((line) => line.includes('mod log scan stopped early')));
    assert.ok(warnings.includes('Mod queue: unavailable right now.'));
    assert.ok(warnings.some((line) => line.includes('This count may be incomplete.')));
    assert.ok(warnings.includes('App-account unread counts: unavailable right now.'));

    const full = previewText(report, settings, 20_000);
    const limit = 1200;
    const text = previewText(report, settings, limit);
    assert.ok(full.length > limit);
    assert.ok(text.length <= limit);
    const cutAt = text.indexOf('Preview shortened to fit this form.');
    assert.ok(cutAt > 0);
    for (const warning of warnings) {
      const at = text.indexOf(warning);
      assert.ok(at >= 0 && at < cutAt, warning);
    }
  });

  it('stops waiting when preview collection exceeds the time limit', async () => {
    const started = Date.now();
    await assert.rejects(
      () => withPreviewTimeout(new Promise(() => undefined), 20),
      (error: unknown) => error instanceof PreviewTimeoutError,
    );
    assert.ok(Date.now() - started < 1000);
    assert.equal(await withPreviewTimeout(Promise.resolve('ready'), 50), 'ready');
  });

  it('fails closed when the moderator check throws', async () => {
    assert.equal(await moderatorCheck(async () => true), true);
    assert.equal(await moderatorCheck(async () => false), false);
    assert.equal(
      await moderatorCheck(async () => {
        throw new Error('moderator lookup failed');
      }),
      false,
    );
  });

  it('shows the preview in a disabled read-only field', () => {
    const form = previewForm('Preview only.');
    assert.equal(form.fields[0]?.disabled, true);
    assert.equal(form.fields[0]?.defaultValue, 'Preview only.');
    assert.equal(form.acceptLabel, 'Close');
  });
});
