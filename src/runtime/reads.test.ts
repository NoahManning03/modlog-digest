import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readListing, type CursorListing } from './listing.ts';
import { conversationIdsFromPage } from './modmailPage.ts';

/**
 * Mirrors the SDK listing iterator: an empty page stops iteration even when a
 * cursor came back, and hasMore stays true.
 */
function listingFromPages<T>(pages: { items: T[]; cursor: boolean }[]): CursorListing<T> & { laterItem: T | undefined } {
  let pageIndex = 0;
  let hasMore = true;
  const laterItem = pages[1]?.items[0];
  return {
    laterItem,
    get hasMore() {
      return hasMore;
    },
    async *[Symbol.asyncIterator]() {
      while (true) {
        const page = pages[pageIndex];
        pageIndex += 1;
        if (!page) {
          hasMore = false;
          return;
        }
        hasMore = page.cursor;
        if (page.items.length === 0) return;
        for (const item of page.items) yield item;
        if (!page.cursor) return;
      }
    },
  };
}

describe('listing reads', () => {
  it('does not treat an empty first page with a cursor as a complete empty read', async () => {
    const listing = listingFromPages([
      { items: [], cursor: true },
      { items: ['queued-item'], cursor: false },
    ]);
    assert.equal(listing.laterItem, 'queued-item');
    const read = await readListing(listing, { limit: 300 });
    assert.equal(read.truncated, true);
    assert.deepEqual(read.items, []);
  });

  it('treats an empty page with no cursor as a complete empty read', async () => {
    const read = await readListing(listingFromPages([{ items: [], cursor: false }]), { limit: 300 });
    assert.equal(read.truncated, false);
    assert.deepEqual(read.items, []);
  });

  it('treats the mod log as complete after an action older than the window', async () => {
    const listing = listingFromPages([
      { items: ['recent', 'older'], cursor: true },
    ]);
    const read = await readListing(listing, {
      limit: 2500,
      isPastWindow: (item) => item === 'older',
    });
    assert.equal(read.truncated, false);
    assert.deepEqual(read.items, ['recent']);
  });
});

describe('modmail pages', () => {
  it('rejects a conversation id list with no conversations object', () => {
    assert.throws(() => conversationIdsFromPage({ conversationIds: [] }), /conversations object/);
  });

  it('counts the union of conversation ids and conversation keys', () => {
    assert.deepEqual(
      conversationIdsFromPage({ conversationIds: ['a'], conversations: { b: {} } }).sort(),
      ['a', 'b'],
    );
    assert.deepEqual(conversationIdsFromPage({ conversationIds: [], conversations: {} }), []);
  });
});
