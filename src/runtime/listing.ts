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

/**
 * Same walk as `readListing`, but a later page that throws keeps the items
 * already read and marks the result truncated. A failure before any item is
 * still thrown, so the caller can report the section as unavailable.
 */
export async function readListingPartial<T>(
  listing: CursorListing<T>,
  options: { limit: number },
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  try {
    for await (const item of listing) {
      items.push(item);
      if (items.length >= options.limit) return { items, truncated: true };
    }
  } catch (error) {
    if (items.length === 0) throw error;
    return { items, truncated: true };
  }
  return { items, truncated: listing.hasMore };
}
