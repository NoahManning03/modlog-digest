import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readListing, readListingPartial, type CursorListing } from './listing.ts';
import { conversationIdsFromPage, createModmailScan, readConversationPage } from './modmailPage.ts';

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

  it('keeps queue items from earlier pages when a later page fails', async () => {
    const listing: CursorListing<string> = {
      hasMore: true,
      async *[Symbol.asyncIterator]() {
        yield 'first';
        throw new Error('later page failed');
      },
    };
    const read = await readListingPartial(listing, { limit: 300 });
    assert.equal(read.truncated, true);
    assert.deepEqual(read.items, ['first']);
  });

  it('still fails a queue read that throws before any item', async () => {
    const listing: CursorListing<string> = {
      hasMore: true,
      async *[Symbol.asyncIterator]() {
        throw new Error('first page failed');
      },
    };
    await assert.rejects(() => readListingPartial(listing, { limit: 300 }), /first page failed/);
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

  it('flags a page whose conversation ids and keys do not match', () => {
    const page = readConversationPage({ conversationIds: ['a'], conversations: { b: {} } });
    assert.equal(page.mismatched, true);
    assert.deepEqual(page.ids, ['a', 'b']);
    assert.equal(page.cursor, 'b');
  });

  it('paginates on the union and stops a repeated cursor as truncated', () => {
    const full = Array.from({ length: 100 }, (_, index) => `id-${index}`);
    const conversations = Object.fromEntries(full.map((id) => [id, {}]));
    const scan = createModmailScan(100);
    assert.equal(scan.add({ conversationIds: full, conversations }), 'continue');
    assert.equal(scan.after, 'id-99');
    assert.equal(scan.add({ conversationIds: full, conversations }), 'done');
    assert.deepEqual(scan.finish(false), { count: 100, truncated: true });
  });

  it('counts a short union page from conversation keys when the id list is short', () => {
    const scan = createModmailScan(100);
    assert.equal(
      scan.add({ conversationIds: ['a'], conversations: { a: {}, b: {} } }),
      'done',
    );
    assert.deepEqual(scan.finish(false), { count: 2, truncated: true });
  });

  it('dedupes conversation ids across pages', () => {
    const first = Array.from({ length: 100 }, (_, index) => `id-${index}`);
    const second = ['id-99', 'id-100'];
    const scan = createModmailScan(100);
    assert.equal(
      scan.add({
        conversationIds: first,
        conversations: Object.fromEntries(first.map((id) => [id, {}])),
      }),
      'continue',
    );
    assert.equal(
      scan.add({
        conversationIds: second,
        conversations: Object.fromEntries(second.map((id) => [id, {}])),
      }),
      'done',
    );
    assert.deepEqual(scan.finish(false), { count: 101, truncated: false });
  });

  it('keeps a matching empty page as a complete zero', () => {
    const scan = createModmailScan(100);
    assert.equal(scan.add({ conversationIds: [], conversations: {} }), 'done');
    assert.deepEqual(scan.finish(false), { count: 0, truncated: false });
  });
});
