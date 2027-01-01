import { reddit } from '@devvit/web/server';
import { toDigestAction } from '../digest/map.ts';
import type { DigestAction, ModmailSnapshot, QueueSnapshot, RemovalReasonRef } from '../digest/types.ts';
import { readListing } from './listing.ts';
import { conversationIdsFromPage } from './modmailPage.ts';

const MAX_MODLOG_ACTIONS = 2500;
const MAX_MODQUEUE_ITEMS = 300;
const MAX_MODMAIL_PAGES = 4;
const MODMAIL_PAGE_SIZE = 100;
const MAX_ROW_LOGS = 40;

type LoggableTarget = {
  id?: string | undefined;
  author?: string | undefined;
  body?: string | undefined;
  permalink?: string | undefined;
  title?: string | undefined;
};

type LoggableRow = {
  type: string;
  details?: string | undefined;
  description?: string | undefined;
  target?: LoggableTarget | undefined;
};

function isBareNumber(value: string | undefined): boolean {
  return typeof value === 'string' && /^\d+$/u.test(value.trim());
}

function targetKind(id: string | undefined): 'post' | 'comment' | 'other' | null {
  if (!id) return null;
  if (id.startsWith('t3_')) return 'post';
  if (id.startsWith('t1_')) return 'comment';
  return 'other';
}

/**
 * New saved responses put an id or list index in details/description, not the title.
 * Log that shape (not author, body, permalink, or post title) so `devvit logs` can confirm it.
 */
function logModlogRow(action: LoggableRow, logged: { count: number }): void {
  const numeric = isBareNumber(action.details) || isBareNumber(action.description);
  if (action.type !== 'addremovalreason' && !numeric) return;
  if (logged.count >= MAX_ROW_LOGS) {
    if (logged.count === MAX_ROW_LOGS) {
      console.log('modlog row log capped', JSON.stringify({ cap: MAX_ROW_LOGS }));
    }
    logged.count += 1;
    return;
  }
  logged.count += 1;
  const description = action.description ?? '';
  const target = action.target;
  console.log(
    'modlog row',
    JSON.stringify({
      type: action.type,
      details: action.details ?? null,
      descriptionSameAsDetails: description === (action.details ?? ''),
      descriptionLength: description.length,
      descriptionPrefix: description.length > 160 ? `${description.slice(0, 160)}…` : description || null,
      targetKind: targetKind(target?.id),
      targetFieldNames: target ? Object.keys(target).sort() : [],
    }),
  );
}

export type ModlogCollection = {
  actions: DigestAction[];
  truncated: boolean;
};

/**
 * The moderation log is newest-first. Stop once a row is older than `since`,
 * and stop early if the cap is hit so a busy community cannot time the request out.
 */
export async function collectModlog(subredditName: string, since: Date): Promise<ModlogCollection> {
  const listing = reddit.getModerationLog({
    subredditName,
    limit: MAX_MODLOG_ACTIONS,
    pageSize: 100,
  });
  const read = await readListing(listing, {
    limit: MAX_MODLOG_ACTIONS,
    isPastWindow: (action) => action.createdAt.getTime() < since.getTime(),
  });
  const logged = { count: 0 };
  const actions: DigestAction[] = [];
  for (const action of read.items) {
    logModlogRow(action, logged);
    actions.push(toDigestAction(action));
  }
  return { actions, truncated: read.truncated };
}

export type RemovalReasonCollection = {
  reasons: RemovalReasonRef[];
  failed: boolean;
};

/** Ordered saved removal reasons. Titles are logged; the message body is not. */
export async function collectRemovalReasons(subredditName: string): Promise<RemovalReasonCollection> {
  try {
    const reasons = await reddit.getSubredditRemovalReasons(subredditName);
    const catalog = reasons.map((reason) => ({ id: reason.id, title: reason.title }));
    console.log(
      'removal reason catalog',
      JSON.stringify(
        catalog.map((reason, index) => ({
          index: index + 1,
          id: reason.id,
          title: reason.title,
        })),
      ),
    );
    return { reasons: catalog, failed: false };
  } catch (error) {
    console.error('Removal reasons fetch failed', error instanceof Error ? error.message : 'unknown');
    return { reasons: [], failed: true };
  }
}

export async function collectQueue(subredditName: string): Promise<QueueSnapshot> {
  try {
    const listing = reddit.getModQueue({
      type: 'all',
      subreddit: subredditName,
      limit: MAX_MODQUEUE_ITEMS,
    });
    // A missing queue response is parsed as an empty list, and a child that
    // cannot be parsed is dropped. Those cases are not distinguishable from a
    // truly empty queue, so a zero count is not used to skip a digest.
    const read = await readListing(listing, { limit: MAX_MODQUEUE_ITEMS });
    let oldest: Date | null = null;
    for (const item of read.items) {
      const created = item.createdAt;
      if (oldest === null || created.getTime() < oldest.getTime()) oldest = created;
    }
    return { status: 'ok', count: read.items.length, oldestCreatedAt: oldest, truncated: read.truncated };
  } catch (error) {
    console.error('Mod queue fetch failed', error instanceof Error ? error.message : 'unknown');
    return { status: 'unavailable', count: 0, oldestCreatedAt: null, truncated: false };
  }
}

async function countNewConversations(subredditName: string): Promise<{ count: number; truncated: boolean }> {
  let count = 0;
  let after: string | undefined;
  for (let page = 0; page < MAX_MODMAIL_PAGES; page += 1) {
    const response = await reddit.modMail.getConversations({
      state: 'new',
      limit: MODMAIL_PAGE_SIZE,
      subreddits: [subredditName],
      ...(after ? { after } : {}),
    });
    const ids = conversationIdsFromPage(response);
    count += ids.length;
    const pageIds = response.conversationIds;
    const next = pageIds.at(-1);
    if (pageIds.length < MODMAIL_PAGE_SIZE || !next || next === after) {
      return { count, truncated: false };
    }
    after = next;
  }
  return { count, truncated: true };
}

export async function collectModmail(subredditName: string): Promise<ModmailSnapshot> {
  let newConversations: number | null = null;
  let newTruncated = false;
  let unreadNew: number | null = null;
  let unreadInProgress: number | null = null;
  let folderError = false;
  let unreadError = false;

  try {
    const counted = await countNewConversations(subredditName);
    newConversations = counted.count;
    newTruncated = counted.truncated;
  } catch (error) {
    folderError = true;
    console.error('Modmail New folder fetch failed', error instanceof Error ? error.message : 'unknown');
  }

  try {
    const unread = await reddit.modMail.getUnreadCount();
    if (typeof unread.new === 'number') unreadNew = unread.new;
    if (typeof unread.inprogress === 'number') unreadInProgress = unread.inprogress;
  } catch (error) {
    unreadError = true;
    console.error('Modmail unread count failed', error instanceof Error ? error.message : 'unknown');
  }

  if (folderError && unreadError) {
    return {
      status: 'unavailable',
      newConversations: null,
      newTruncated: false,
      unreadNew: null,
      unreadInProgress: null,
    };
  }
  return {
    status: folderError || unreadError ? 'partial' : 'ok',
    newConversations,
    newTruncated,
    unreadNew,
    unreadInProgress,
  };
}
