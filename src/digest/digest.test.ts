import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDigest } from './aggregate.ts';
import { digestSubject, formatDigest } from './format.ts';
import { toDigestAction } from './map.ts';
import { isAutomatedModerator, modLabel, parseDay, parseHour, weeklyCron } from './settings.ts';
import { NO_REASON, SPAM_REASON, type DigestAction, type DigestInput } from './types.ts';

const NOW = new Date('2026-12-08T14:00:00.000Z');

function hoursAgo(hours: number): Date {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1000);
}

function action(partial: DigestAction): DigestAction {
  return partial;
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

describe('toDigestAction', () => {
  it('keeps removal details and classifies the target from its id', () => {
    const mapped = toDigestAction({
      id: 'ModAction_1',
      type: 'removelink',
      moderatorName: 'alice',
      createdAt: NOW,
      details: 'confirm_spam',
      description: undefined,
      target: { id: 't3_abc', author: 'spammer' },
    });
    assert.equal(mapped.targetKind, 'post');
    assert.equal(mapped.targetAuthor, 'spammer');
    assert.equal(mapped.details, 'confirm_spam');
    assert.equal(mapped.description, undefined);

    const comment = toDigestAction({
      id: 'ModAction_2',
      type: 'removecomment',
      moderatorName: 'bob',
      createdAt: NOW,
      target: { id: 't1_xyz', author: 'commenter' },
    });
    assert.equal(comment.targetKind, 'comment');
  });
});

describe('schedule settings', () => {
  it('defaults the weekly cron to Monday 14:00 UTC', () => {
    assert.equal(weeklyCron(1, 14), '0 14 * * 1');
    assert.equal(parseDay('1'), 1);
    assert.equal(parseHour(14), 14);
    assert.equal(parseDay('7'), undefined);
    assert.equal(parseHour('24'), undefined);
  });

  it('labels anonymized mods in spreadsheet order', () => {
    assert.equal(modLabel(0), 'Mod A');
    assert.equal(modLabel(25), 'Mod Z');
    assert.equal(modLabel(26), 'Mod AA');
    assert.equal(isAutomatedModerator('u/AutoModerator'), true);
    assert.equal(isAutomatedModerator('reddit'), true);
    assert.equal(isAutomatedModerator('alice'), false);
  });
});

describe('buildDigest', () => {
  const actions: DigestAction[] = [
    action({
      id: 'old',
      type: 'removelink',
      moderatorName: 'alice',
      createdAt: hoursAgo(24 * 15),
      targetId: 't3_old',
      targetAuthor: 'olduser',
    }),
    action({
      id: 'prior-remove',
      type: 'removelink',
      moderatorName: 'alice',
      createdAt: hoursAgo(24 * 8),
      targetId: 't3_prior',
      targetAuthor: 'prioruser',
      details: 'Rule 9',
    }),
    action({
      id: 'post-remove',
      type: 'removelink',
      moderatorName: 'alice',
      createdAt: hoursAgo(2),
      targetId: 't3_a',
      targetAuthor: 'spammer',
    }),
    action({
      id: 'post-reason',
      type: 'addremovalreason',
      moderatorName: 'alice',
      createdAt: hoursAgo(2),
      targetId: 't3_a',
      details: 'Rule 1: Be civil',
      description: 'Hello, this was removed.',
    }),
    action({
      id: 'post-remove-2',
      type: 'removelink',
      moderatorName: 'alice',
      createdAt: hoursAgo(1),
      targetId: 't3_a',
      targetAuthor: 'spammer',
    }),
    action({
      id: 'comment-remove',
      type: 'removecomment',
      moderatorName: 'bob',
      createdAt: hoursAgo(3),
      targetId: 't1_c',
      targetAuthor: 'commenter',
      details: 'Rule 2: Stay on topic',
    }),
    action({
      id: 'spam-comment',
      type: 'spamcomment',
      moderatorName: 'bob',
      createdAt: hoursAgo(4),
      targetId: 't1_s',
      targetAuthor: 'spammer',
      details: 'confirm_spam',
    }),
    action({
      id: 'uuid-reason',
      type: 'addremovalreason',
      moderatorName: 'bob',
      createdAt: hoursAgo(4),
      targetId: 't1_missing',
      details: '0123456789abcdef0123456789abcdef',
      description: 'No pictures of the parking lot\nPlease read the rules.',
    }),
    action({
      id: 'automod',
      type: 'removecomment',
      moderatorName: 'u/AutoModerator',
      createdAt: hoursAgo(5),
      targetId: 't1_auto',
      targetAuthor: 'spammer',
    }),
    action({
      id: 'ban',
      type: 'banuser',
      moderatorName: 'alice',
      createdAt: hoursAgo(6),
      targetAuthor: 'spammer',
    }),
    action({
      id: 'reddit-approve',
      type: 'approvelink',
      moderatorName: 'reddit',
      createdAt: hoursAgo(7),
      targetId: 't3_admin',
    }),
    action({
      id: 'future',
      type: 'lock',
      moderatorName: 'alice',
      createdAt: new Date(NOW.getTime() + 60_000),
    }),
  ];

  it('counts this week against the prior week and drops anything outside 14 days', () => {
    const report = buildDigest(input(actions));
    assert.equal(report.totalCurrent, 9);
    assert.equal(report.totalPrior, 1);
    const removals = report.actions.find((row) => row.label === 'Remove post');
    assert.ok(removals);
    assert.equal(removals.current, 2);
    assert.equal(removals.prior, 1);
    assert.equal(report.postRemovals.current, 2);
    assert.equal(report.postRemovals.prior, 1);
    assert.equal(report.commentRemovals.current, 3);
  });

  it('attaches removal reasons when the log has them and groups the rest', () => {
    const report = buildDigest(input(actions));
    const posts = new Map(report.postReasons.map((row) => [row.label, row.current]));
    assert.equal(posts.get('Rule 1: Be civil'), 1);
    assert.equal(posts.get(NO_REASON), 1);
    assert.equal(posts.get('Rule 9'), 0);

    const comments = new Map(report.commentReasons.map((row) => [row.label, row.current]));
    assert.equal(comments.get('Rule 2: Stay on topic'), 1);
    assert.equal(comments.get(SPAM_REASON), 1);
    assert.equal(comments.get('No pictures of the parking lot'), undefined);
    assert.equal(report.removalsWithReason, 2);
    assert.equal(report.removalCount, 5);
  });

  it('does not reuse one removal reason for two removals of the same target', () => {
    const report = buildDigest(input(actions));
    const rule = report.postReasons.find((row) => row.label === 'Rule 1: Be civil');
    const missing = report.postReasons.find((row) => row.label === NO_REASON);
    assert.equal(rule?.current, 1);
    assert.equal(missing?.current, 1);
  });

  it('separates AutoModerator and reddit from human workload', () => {
    const report = buildDigest(input(actions));
    assert.deepEqual(
      report.humanMods.map((row) => row.label),
      ['alice', 'bob'],
    );
    const alice = report.humanMods[0];
    assert.ok(alice);
    assert.equal(alice.current, 4);
    assert.equal(alice.prior, 1);
    assert.deepEqual(
      report.automatedMods.map((row) => [row.label, row.current]),
      [
        ['AutoModerator', 1],
        ['reddit', 1],
      ],
    );
  });

  it('hides human names and keeps platform accounts named', () => {
    const report = buildDigest(input(actions, { anonymizeMods: true }));
    assert.deepEqual(
      report.humanMods.map((row) => [row.label, row.prior]),
      [
        ['Mod A', null],
        ['Mod B', null],
      ],
    );
    assert.equal(report.automatedMods[0]?.label, 'AutoModerator');
    const text = formatDigest(report);
    assert.equal(text.includes('alice'), false);
    assert.equal(text.includes('bob'), false);
    assert.equal(text.includes('AutoModerator'), true);
    assert.equal(text.includes('u/spammer'), true);
  });

  it('ranks removed and banned accounts', () => {
    const report = buildDigest(input(actions));
    assert.equal(report.topRemovalUsers[0]?.username, 'spammer');
    assert.equal(report.topRemovalUsers[0]?.count, 4);
    assert.equal(report.topBanUsers[0]?.username, 'spammer');
    assert.equal(report.topBanUsers[0]?.count, 1);
    assert.equal(
      report.topRemovalUsers.some((row) => row.username === 'olduser'),
      false,
    );
  });

  it('uses a removal description when the details field is only an id', () => {
    const report = buildDigest(
      input([
        action({
          id: 'remove',
          type: 'removecomment',
          moderatorName: 'cara',
          createdAt: hoursAgo(1),
          targetId: 't1_x',
          targetAuthor: 'someone',
        }),
        action({
          id: 'reason',
          type: 'addremovalreason',
          moderatorName: 'cara',
          createdAt: hoursAgo(1),
          targetId: 't1_x',
          details: '0123456789abcdef',
          description: 'Off-topic photo',
        }),
      ]),
    );
    assert.equal(report.commentReasons[0]?.label, 'Off-topic photo');
    assert.equal(report.removalsWithReason, 1);
  });
});

describe('formatDigest', () => {
  it('renders queue, modmail, and week-over-week deltas in readable markdown', () => {
    const report = buildDigest(
      input([
        action({
          id: 'one',
          type: 'removelink',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
          targetId: 't3_a',
          targetAuthor: 'spammer',
          details: 'Rule 1',
        }),
      ]),
    );
    const text = formatDigest(report);
    const subject = digestSubject('example', NOW);
    assert.equal(subject, 'r/example mod digest · Tuesday 2026-12-08');
    assert.match(text, /Posts: 1 \(\+1 vs prior week\)/);
    assert.match(text, /2 items/);
    assert.match(text, /waiting 2d 2h/);
    assert.match(text, /New conversations in this community's New folder: 3/);
    assert.match(text, /not each moderator's personal inbox/);
    assert.equal(text.includes('|'), false);
    assert.ok(text.length < 9000);
  });

  it('stays within the modmail character budget', () => {
    const many: DigestAction[] = [];
    for (let index = 0; index < 40; index += 1) {
      many.push(
        action({
          id: `r${index}`,
          type: 'removelink',
          moderatorName: `mod${index}`,
          createdAt: hoursAgo(1),
          targetId: `t3_${index}`,
          targetAuthor: `user${index}`,
          details: `Rule ${index} ${'x'.repeat(40)}`,
        }),
      );
    }
    const text = formatDigest(buildDigest(input(many)), { maxChars: 800 });
    assert.ok(text.length <= 800);
    assert.match(text, /Truncated to fit modmail|shortened to fit modmail/);
  });

  it('still explains an empty week', () => {
    const text = formatDigest(
      buildDigest(
        input([], {
          modqueue: { status: 'unavailable', count: 0, oldestCreatedAt: null, truncated: false },
          modmail: {
            status: 'unavailable',
            newConversations: null,
            newTruncated: false,
            unreadNew: null,
            unreadInProgress: null,
          },
        }),
      ),
    );
    assert.match(text, /No mod log actions/);
    assert.match(text, /Mod queue: unavailable/);
    assert.match(text, /Modmail counts: unavailable/);
  });
});
