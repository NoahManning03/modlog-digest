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
