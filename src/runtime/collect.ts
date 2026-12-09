import { reddit } from '@devvit/web/server';
import { toDigestAction } from '../digest/map.ts';
import type { DigestAction, ModmailSnapshot, QueueSnapshot } from '../digest/types.ts';

const MAX_MODLOG_ACTIONS = 2500;
const MAX_MODQUEUE_ITEMS = 300;
const MAX_MODMAIL_PAGES = 4;
const MODMAIL_PAGE_SIZE = 100;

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
  const actions: DigestAction[] = [];
  for await (const action of listing) {
    if (action.createdAt.getTime() < since.getTime()) {
      return { actions, truncated: false };
    }
    actions.push(toDigestAction(action));
    if (actions.length >= MAX_MODLOG_ACTIONS) {
      return { actions, truncated: true };
    }
  }
  return { actions, truncated: false };
}

export async function collectQueue(subredditName: string): Promise<QueueSnapshot> {
  try {
    const listing = reddit.getModQueue({
      type: 'all',
      subreddit: subredditName,
      limit: MAX_MODQUEUE_ITEMS,
    });
    let count = 0;
    let oldest: Date | null = null;
    for await (const item of listing) {
      count += 1;
      const created = item.createdAt;
      if (oldest === null || created.getTime() < oldest.getTime()) oldest = created;
      if (count >= MAX_MODQUEUE_ITEMS) {
        return { status: 'ok', count, oldestCreatedAt: oldest, truncated: true };
      }
    }
    return { status: 'ok', count, oldestCreatedAt: oldest, truncated: false };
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
    const ids = response.conversationIds.length > 0 ? response.conversationIds : Object.keys(response.conversations);
    count += ids.length;
    const next = ids.at(-1);
    if (ids.length < MODMAIL_PAGE_SIZE || !next || next === after) {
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
