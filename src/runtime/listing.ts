/**
 * The Devvit listing iterator stops when a page has no children, even if the
 * response still includes a cursor. After that stop, `hasMore` stays true.
 * A read is complete only when an item is older than the window, or when
 * `hasMore` is false. Anything else is truncated so a later page is not
 * treated as an empty log or queue.
 */
export type CursorListing<T> = AsyncIterable<T> & {
  readonly hasMore: boolean;
};

export async function readListing<T>(
  listing: CursorListing<T>,
  options: { limit: number; isPastWindow?: (item: T) => boolean },
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  for await (const item of listing) {
    if (options.isPastWindow?.(item)) return { items, truncated: false };
    items.push(item);
    if (items.length >= options.limit) return { items, truncated: true };
  }
  return { items, truncated: listing.hasMore };
}
