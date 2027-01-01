/**
 * A New-folder page is usable only when both fields are present.
 * `{ conversationIds: [] }` with no `conversations` object is a failed read,
 * not an empty inbox. Ids from either field are counted once.
 */
export function conversationIdsFromPage(response: unknown): string[] {
  if (response === null || typeof response !== 'object') {
    throw new Error('Modmail conversations response is missing');
  }
  const page = response as { conversationIds?: unknown; conversations?: unknown };
  if (!Array.isArray(page.conversationIds)) {
    throw new Error('Modmail conversations response is missing conversation ids');
  }
  if (page.conversations === null || typeof page.conversations !== 'object' || Array.isArray(page.conversations)) {
    throw new Error('Modmail conversations response is missing the conversations object');
  }

  const ids = new Set<string>();
  for (const id of page.conversationIds) {
    if (typeof id !== 'string' || id === '') throw new Error('Modmail conversation id is invalid');
    ids.add(id);
  }
  for (const id of Object.keys(page.conversations)) ids.add(id);
  return [...ids];
}

export type ConversationPage = {
  /** Union of `conversationIds` and the conversations keys, ids first. */
  ids: string[];
  /** Last id in that union, used as the next `after` cursor. */
  cursor: string | undefined;
  /** True when the id list and the conversations keys are not the same set. */
  mismatched: boolean;
};

/**
 * A page is read from the union, not from `conversationIds` alone.
 * A mismatch between the two fields means the page may be incomplete.
 */
export function readConversationPage(response: unknown): ConversationPage {
  conversationIdsFromPage(response);
  const page = response as { conversationIds: string[]; conversations: Record<string, unknown> };
  const listed = new Set(page.conversationIds);
  const keys = Object.keys(page.conversations);
  const keySet = new Set(keys);
  const mismatched = listed.size !== keySet.size || keys.some((id) => !listed.has(id));
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of [...page.conversationIds, ...keys]) {
    if (seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  return { ids: ordered, cursor: ordered.at(-1), mismatched };
}

export type ModmailScan = {
  readonly after: string | undefined;
  add(response: unknown): 'continue' | 'done';
  finish(hitPageCap: boolean): { count: number; truncated: boolean };
};

/**
 * Walk New-folder pages. Pagination uses the union length. A repeated cursor,
 * a mismatched page, or hitting the page cap marks the count truncated.
 * Ids are counted once across pages.
 */
export function createModmailScan(pageSize: number): ModmailScan {
  const seen = new Set<string>();
  let incomplete = false;
  let after: string | undefined;
  return {
    get after() {
      return after;
    },
    add(response: unknown) {
      const page = readConversationPage(response);
      if (page.mismatched) incomplete = true;
      for (const id of page.ids) seen.add(id);
      if (page.ids.length < pageSize || !page.cursor) {
        if (page.ids.length >= pageSize && !page.cursor) incomplete = true;
        return 'done';
      }
      if (page.cursor === after) {
        incomplete = true;
        return 'done';
      }
      after = page.cursor;
      return 'continue';
    },
    finish(hitPageCap: boolean) {
      return { count: seen.size, truncated: incomplete || hitPageCap };
    },
  };
}
