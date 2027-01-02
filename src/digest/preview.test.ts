import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDigest } from './aggregate.ts';
import { PREVIEW_LIMIT, previewForm, previewIntro, previewText } from './preview.ts';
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

  it('shows the preview in a disabled read-only field', () => {
    const form = previewForm('Preview only.');
    assert.equal(form.fields[0]?.disabled, true);
    assert.equal(form.fields[0]?.defaultValue, 'Preview only.');
    assert.equal(form.acceptLabel, 'Close');
  });
});
