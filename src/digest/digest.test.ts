import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDigest } from './aggregate.ts';
import { digestSubject, formatDigest } from './format.ts';
import { actionLabel, humanizeActionType } from './labels.ts';
import { toDigestAction } from './map.ts';
import {
  DEFAULT_DIGEST_DAY,
  DEFAULT_DIGEST_HOUR,
  DIGEST_DAY_ERROR,
  DIGEST_HOUR_ERROR,
  digestSettingsFromStored,
  isAutomatedModerator,
  modLabel,
  parseBoolean,
  parseDay,
  parseDelivery,
  parseHour,
  validateDigestDay,
  validateDigestHour,
  weeklyCron,
} from './settings.ts';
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

  it('accepts the Monday and 00:00 UTC selections Devvit sends as one-element arrays', () => {
    assert.deepEqual(validateDigestDay(['1']), { day: 1 });
    assert.deepEqual(validateDigestHour(['0']), { hour: 0 });
    assert.equal(parseDay(['1']), 1);
    assert.equal(parseHour(['0']), 0);
    assert.equal(parseDay([1]), 1);
    assert.equal(parseHour([0]), 0);
    assert.equal(parseDay('1'), 1);
    assert.equal(parseHour('0'), 0);
    assert.equal(parseHour(0), 0);
    assert.equal(parseDelivery(['notification']), 'notification');
    assert.equal(parseDelivery('notification'), 'notification');
    assert.equal(parseDelivery(['discussion']), 'discussion');
  });

  it('still rejects a day or hour that is not a real choice', () => {
    assert.deepEqual(validateDigestDay(['7']), { error: DIGEST_DAY_ERROR });
    assert.deepEqual(validateDigestDay('7'), { error: 'Choose a day of the week.' });
    assert.deepEqual(validateDigestDay([]), { error: DIGEST_DAY_ERROR });
    assert.deepEqual(validateDigestDay(['1', '2']), { error: DIGEST_DAY_ERROR });
    assert.deepEqual(validateDigestDay('Monday'), { error: DIGEST_DAY_ERROR });
    assert.deepEqual(validateDigestDay(undefined), { error: DIGEST_DAY_ERROR });
    assert.deepEqual(validateDigestHour(['24']), { error: DIGEST_HOUR_ERROR });
    assert.deepEqual(validateDigestHour('24'), { error: 'Choose an hour from 0 to 23 UTC.' });
    assert.deepEqual(validateDigestHour([]), { error: DIGEST_HOUR_ERROR });
    assert.deepEqual(validateDigestHour([-1]), { error: DIGEST_HOUR_ERROR });
    assert.deepEqual(validateDigestHour('00:00 UTC'), { error: DIGEST_HOUR_ERROR });
    assert.equal(parseDay(['7']), undefined);
    assert.equal(parseHour(['24']), undefined);
  });

  it('unwraps a one-element boolean setting', () => {
    assert.equal(parseBoolean([true], false), true);
    assert.equal(parseBoolean(['true'], false), true);
    assert.equal(parseBoolean([false], true), false);
    assert.equal(parseBoolean(['false'], true), false);
    assert.equal(parseBoolean([], false), false);
  });

  it('reads saved select arrays as the chosen day, hour, and delivery', () => {
    assert.deepEqual(
      digestSettingsFromStored({
        day: ['5'],
        hour: ['0'],
        delivery: ['notification'],
        anonymizeMods: false,
      }),
      { day: 5, hour: 0, delivery: 'notification', anonymizeMods: false },
    );
    assert.deepEqual(
      digestSettingsFromStored({
        day: '3',
        hour: 9,
        delivery: 'discussion',
        anonymizeMods: true,
      }),
      { day: 3, hour: 9, delivery: 'discussion', anonymizeMods: true },
    );
    assert.deepEqual(
      digestSettingsFromStored({
        day: [],
        hour: ['24'],
        delivery: [],
        anonymizeMods: undefined,
      }),
      {
        day: DEFAULT_DIGEST_DAY,
        hour: DEFAULT_DIGEST_HOUR,
        delivery: 'discussion',
        anonymizeMods: false,
      },
    );
  });

  it('labels anonymized mods in spreadsheet order', () => {
    assert.equal(modLabel(0), 'Mod A');
    assert.equal(modLabel(25), 'Mod Z');
    assert.equal(modLabel(26), 'Mod AA');
    assert.equal(isAutomatedModerator('u/AutoModerator'), true);
    assert.equal(isAutomatedModerator('reddit'), true);
    assert.equal(isAutomatedModerator('u/devvit-dev-bot'), true);
    assert.equal(isAutomatedModerator('modlog-digest'), true);
    assert.equal(isAutomatedModerator('u/other-app', ['Other-App']), true);
    assert.equal(isAutomatedModerator('alice'), false);
    assert.equal(isAutomatedModerator('alice', ['modlog-digest']), false);
  });
});

describe('action labels', () => {
  it('humanizes raw mod-log action names', () => {
    assert.equal(actionLabel('acceptmoderatorinvite'), 'Accept mod invite');
    assert.equal(actionLabel('wikirevise'), 'Wiki edit');
    assert.equal(actionLabel('edit_saved_response'), 'Saved response change');
    assert.equal(actionLabel('removelink'), 'Remove post');
    assert.equal(actionLabel('some_new_action'), 'Some New Action');
    assert.equal(humanizeActionType('editSavedResponse'), 'Edit Saved Response');
    assert.equal(humanizeActionType('set_nsfw_flag'), 'Set NSFW Flag');

    const report = buildDigest(
      input([
        action({
          id: 'invite',
          type: 'acceptmoderatorinvite',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
        }),
        action({
          id: 'wiki',
          type: 'wikirevise',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
        }),
        action({
          id: 'saved',
          type: 'edit_saved_response',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
        }),
      ]),
    );
    const labels = report.actions.map((row) => row.label);
    assert.deepEqual(labels, ['Accept mod invite', 'Saved response change', 'Wiki edit']);
    assert.equal(labels.includes('acceptmoderatorinvite'), false);
    assert.equal(labels.includes('wikirevise'), false);
    assert.equal(labels.includes('edit_saved_response'), false);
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

  it('counts this week against the prior week and drops anything older than 14 days', () => {
    const report = buildDigest(input(actions));
    assert.equal(report.totalCurrent, 10);
    assert.equal(report.totalPrior, 1);
    const removals = report.actions.find((row) => row.label === 'Remove post');
    assert.ok(removals);
    assert.equal(removals.current, 2);
    assert.equal(removals.prior, 1);
    assert.equal(report.postRemovals.current, 2);
    assert.equal(report.postRemovals.prior, 1);
    assert.equal(report.commentRemovals.current, 3);
  });

  it('counts an action timestamped one second after the run started', () => {
    const report = buildDigest(
      input([
        action({
          id: 'during-fetch',
          type: 'removelink',
          moderatorName: 'alice',
          createdAt: new Date(NOW.getTime() + 1000),
        }),
      ]),
    );
    assert.equal(report.totalCurrent, 1);
    assert.equal(report.totalPrior, 0);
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
    assert.equal(alice.current, 5);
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

  it('resolves a numeric saved-response id to the removal reason title', () => {
    const report = buildDigest(
      input(
        [
          action({
            id: 'remove',
            type: 'removelink',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_rule',
            targetAuthor: 'someone',
          }),
          action({
            id: 'reason',
            type: 'addremovalreason',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_rule',
            details: '1',
            description: 'Please read the rules before posting again.',
          }),
        ],
        {
          removalReasons: [{ id: 'abc123', title: 'Test rule: off-topic' }],
        },
      ),
    );
    assert.equal(report.postReasons[0]?.label, 'Test rule: off-topic');
    assert.equal(report.removalsWithReason, 1);
    const text = formatDigest(report);
    assert.match(text, /Test rule: off-topic/);
    assert.equal(text.includes('`1`'), false);
  });

  it('uses a later list position when the token is not a reason id', () => {
    const report = buildDigest(
      input(
        [
          action({
            id: 'remove',
            type: 'removelink',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_second',
            targetAuthor: 'someone',
          }),
          action({
            id: 'reason',
            type: 'addremovalreason',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_second',
            details: '2',
            description: '2',
          }),
        ],
        {
          removalReasons: [
            { id: 'aaa', title: 'First rule' },
            { id: 'bbb', title: 'Second rule' },
          ],
        },
      ),
    );
    assert.equal(report.postReasons[0]?.label, 'Second rule');
  });

  it('matches a removal-reason id before the list position', () => {
    const report = buildDigest(
      input(
        [
          action({
            id: 'remove',
            type: 'removelink',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_id',
            targetAuthor: 'someone',
          }),
          action({
            id: 'reason',
            type: 'addremovalreason',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_id',
            details: '1',
            description: '1',
          }),
        ],
        {
          removalReasons: [
            { id: 'aaa', title: 'First in the list' },
            { id: '1', title: 'Matched by id' },
          ],
        },
      ),
    );
    assert.equal(report.postReasons[0]?.label, 'Matched by id');
  });

  it('never shows an unresolved reason id as a bare number', () => {
    const report = buildDigest(
      input([
        action({
          id: 'remove',
          type: 'removelink',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
          targetId: 't3_num',
          targetAuthor: 'someone',
        }),
        action({
          id: 'reason',
          type: 'addremovalreason',
          moderatorName: 'alice',
          createdAt: hoursAgo(1),
          targetId: 't3_num',
          details: '1',
          description: '1',
        }),
      ]),
    );
    assert.equal(report.postReasons[0]?.label, 'Reason #1');
    const text = formatDigest(report);
    assert.match(text, /Reason #1/);
    assert.equal(text.includes('`1`'), false);
  });

  it('groups devvit-dev-bot and app accounts with automated moderators', () => {
    const report = buildDigest(
      input(
        [
          action({
            id: 'human',
            type: 'lock',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
          }),
          action({
            id: 'bot',
            type: 'removelink',
            moderatorName: 'u/devvit-dev-bot',
            createdAt: hoursAgo(1),
            targetId: 't3_bot',
            targetAuthor: 'someone',
          }),
          action({
            id: 'app',
            type: 'approvelink',
            moderatorName: 'modlog-digest',
            createdAt: hoursAgo(2),
            targetId: 't3_app',
          }),
          action({
            id: 'other',
            type: 'sticky',
            moderatorName: 'other-app',
            createdAt: hoursAgo(3),
          }),
          action({
            id: 'helper',
            type: 'unlock',
            moderatorName: 'devvit-helper',
            createdAt: hoursAgo(4),
          }),
        ],
        { appAccounts: ['other-app'], anonymizeMods: true },
      ),
    );
    assert.deepEqual(
      report.humanMods.map((row) => row.label),
      ['Mod A'],
    );
    assert.deepEqual(
      report.automatedMods.map((row) => row.label),
      ['devvit-dev-bot', 'devvit-helper', 'modlog-digest', 'other-app'],
    );
    const text = formatDigest(report);
    assert.equal(text.includes('u/alice'), false);
    assert.match(text, /devvit-dev-bot/);
    assert.match(text, /modlog-digest/);
    assert.match(text, /other-app/);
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

  it('does not call a truncated empty queue or modmail page a confident zero', () => {
    const text = formatDigest(
      buildDigest(
        input([], {
          modqueue: { status: 'ok', count: 0, oldestCreatedAt: null, truncated: true },
          modmail: {
            status: 'ok',
            newConversations: 0,
            newTruncated: true,
            unreadNew: 0,
            unreadInProgress: 0,
          },
        }),
      ),
    );
    assert.match(text, /No items found in the mod queue\. This section may be incomplete\./);
    assert.equal(text.includes('Mod queue is empty.'), false);
    assert.match(text, /0 or more/);
    assert.match(text, /may be incomplete/);
    assert.equal(text.includes('..'), false);
  });

  it('ends every truncated or failed note with a single period', () => {
    const queues = [
      { status: 'ok' as const, count: 0, oldestCreatedAt: null, truncated: false },
      { status: 'ok' as const, count: 0, oldestCreatedAt: null, truncated: true },
      { status: 'ok' as const, count: 2, oldestCreatedAt: hoursAgo(4), truncated: false },
      { status: 'ok' as const, count: 2, oldestCreatedAt: hoursAgo(4), truncated: true },
      { status: 'unavailable' as const, count: 0, oldestCreatedAt: null, truncated: false },
    ];
    const mails = [
      {
        status: 'ok' as const,
        newConversations: 0,
        newTruncated: false,
        unreadNew: 0,
        unreadInProgress: 0,
      },
      {
        status: 'ok' as const,
        newConversations: 0,
        newTruncated: true,
        unreadNew: 0,
        unreadInProgress: 0,
      },
      {
        status: 'partial' as const,
        newConversations: null,
        newTruncated: false,
        unreadNew: 1,
        unreadInProgress: 0,
      },
      {
        status: 'partial' as const,
        newConversations: 2,
        newTruncated: false,
        unreadNew: null,
        unreadInProgress: null,
      },
      {
        status: 'unavailable' as const,
        newConversations: null,
        newTruncated: false,
        unreadNew: null,
        unreadInProgress: null,
      },
    ];
    for (const modqueue of queues) {
      for (const modmail of mails) {
        for (const modlogTruncated of [false, true]) {
          const text = formatDigest(buildDigest(input([], { modqueue, modmail, modlogTruncated })));
          assert.equal(text.includes('..'), false, text);
        }
      }
    }
  });

  it('keeps a normal empty week the same except for the queue wording', () => {
    const text = formatDigest(
      buildDigest(
        input([], {
          modqueue: { status: 'ok', count: 0, oldestCreatedAt: null, truncated: false },
          modmail: {
            status: 'ok',
            newConversations: 0,
            newTruncated: false,
            unreadNew: 0,
            unreadInProgress: 0,
          },
        }),
      ),
    );
    assert.equal(
      text,
      [
        '**Mod digest** for `r/example`',
        'Generated 2026-12-08 14:00:00 UTC',
        'This week: 2026-12-01 14:00:00 UTC to 2026-12-08 14:00:00 UTC',
        'Compared with the previous 7 days (from 2026-11-24 14:00:00 UTC).',
        '',
        '### Actions',
        '0 this week (no change vs prior week).',
        'No mod log actions in the last 14 days.',
        '',
        '### Removals',
        'Posts: 0 (no change vs prior week)',
        'Comments: 0 (no change vs prior week)',
        'No post or comment removals this week.',
        '',
        '### Moderator workload',
        'No human moderator actions in the last 14 days.',
        '',
        'Automated and platform accounts are listed separately and are not anonymized:',
        'No AutoModerator, app, or platform actions in the last 14 days.',
        '',
        '### Accounts with the most removals',
        'No removals with an author on the log this week.',
        '',
        '### Accounts with the most bans',
        'No bans this week.',
        '',
        '### Mod queue',
        'No items found in the mod queue.',
        '',
        '### Modmail',
        "New conversations in this community's New folder: 0. That folder is the shared unanswered queue, not a personal unread count.",
        "Unread counts reported for this app account: new 0, in progress 0. The unread API is not filtered by subreddit and is not each moderator's personal inbox.",
        '',
        '_Sent only to moderators. This app does not store the digest text or the usernames in it._',
      ].join('\n'),
    );
  });

  it('keeps a normal busy week byte-identical', () => {
    const text = formatDigest(
      buildDigest(
        input([
          action({
            id: 'one',
            type: 'removelink',
            moderatorName: 'alice',
            createdAt: hoursAgo(1),
            targetId: 't3_a',
            targetAuthor: 'spammer',
            details: 'Rule 1',
            targetKind: 'post',
          }),
        ]),
      ),
    );
    assert.equal(
      text,
      [
        '**Mod digest** for `r/example`',
        'Generated 2026-12-08 14:00:00 UTC',
        'This week: 2026-12-01 14:00:00 UTC to 2026-12-08 14:00:00 UTC',
        'Compared with the previous 7 days (from 2026-11-24 14:00:00 UTC).',
        '',
        '### Actions',
        '1 this week (+1 vs prior week).',
        '- `Remove post`: 1 (+1 vs prior week)',
        '',
        '### Removals',
        'Posts: 1 (+1 vs prior week)',
        'Comments: 0 (no change vs prior week)',
        '',
        "A removal reason was found for 1 of 1 removals this week. Saved removal reasons are matched by id or by their place in this community's removal-reason list. An id that cannot be matched is shown as Reason #id. Otherwise the row is grouped as `No reason recorded` or `Marked as spam`.",
        '',
        'Posts by reason:',
        '- `Rule 1`: 1 (+1 vs prior week)',
        '',
        'Comments by reason:',
        '- none',
        '',
        '### Moderator workload',
        'Human moderators:',
        '- `alice`: 1 (+1 vs prior week)',
        '',
        'Automated and platform accounts are listed separately and are not anonymized:',
        'No AutoModerator, app, or platform actions in the last 14 days.',
        '',
        '### Accounts with the most removals',
        '- `u/spammer`: 1',
        '',
        '### Accounts with the most bans',
        'No bans this week.',
        '',
        '### Mod queue',
        '2 items. Oldest item in the fetched set has been waiting 2d 2h.',
        '',
        '### Modmail',
        "New conversations in this community's New folder: 3. That folder is the shared unanswered queue, not a personal unread count.",
        "Unread counts reported for this app account: new 4, in progress 1. The unread API is not filtered by subreddit and is not each moderator's personal inbox.",
        '',
        '_Sent only to moderators. This app does not store the digest text or the usernames in it._',
      ].join('\n'),
    );
  });

  it('puts a generic truncated-log warning under Actions and qualifies empty sections', () => {
    const text = formatDigest(buildDigest(input([], { modlogTruncated: true, modlogScanned: 2500 })));
    const actionsAt = text.indexOf('### Actions');
    const warningAt = text.indexOf('The mod log scan stopped early, so these counts may be incomplete.');
    const removalsAt = text.indexOf('### Removals');
    assert.ok(actionsAt >= 0 && warningAt > actionsAt && warningAt < removalsAt);
    assert.equal(text.includes('Totals can be low on a very active community.'), false);
    assert.equal(text.includes('stopped after 2500'), false);
    assert.match(text, /No mod log actions found \(scan incomplete\)\./);
    assert.match(text, /No post or comment removals found \(scan incomplete\)\./);
    assert.match(text, /No human moderator actions found \(scan incomplete\)\./);
    assert.match(text, /No AutoModerator, app, or platform actions found \(scan incomplete\)\./);
    assert.match(text, /No removals with an author found \(scan incomplete\)\./);
    assert.match(text, /No bans found \(scan incomplete\)\./);
  });

  it('says a partial mod queue count may be incomplete', () => {
    const text = formatDigest(
      buildDigest(
        input([], {
          modqueue: { status: 'ok', count: 2, oldestCreatedAt: hoursAgo(4), truncated: true },
        }),
      ),
    );
    assert.match(text, /This count may be incomplete\./);
    assert.equal(text.includes('No items found in the mod queue.'), false);
  });
});
