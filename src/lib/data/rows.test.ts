import { describe, expect, it } from 'vitest';
import { fetchAllRows, fromRow, NoRowChangedError, requireRows, rowsOf } from './rows';
import type { Article, Category, Comment } from './story';

describe("the database's columns, as the app reads them", () => {
  it("a note knows whether it is hidden, and whether it is the site's own", () => {
    // by_staff was missing from the list of names this rule replaced, and the
    // badge on the site's own notes never showed.
    expect(fromRow<Comment>({ id: 'n', by_staff: true, hidden_at: '2026-11-10T10:00:00Z', user_display_name: 'Ana' }))
      .toEqual({ id: 'n', byStaff: true, hiddenAt: '2026-11-10T10:00:00Z', userDisplayName: 'Ana' });
  });

  it('a story keeps its schedule and its place in both languages', () => {
    expect(fromRow<Article>({ is_published: false, publish_at: '2026-12-01T07:00:00Z', place_name_en: 'The mill', place_name_ro: 'Moara' }))
      .toEqual({ isPublished: false, publishAt: '2026-12-01T07:00:00Z', placeNameEn: 'The mill', placeNameRo: 'Moara' });
  });

  it('a shelf has its descriptions and its place', () => {
    expect(fromRow<Category>({ description_en: 'Painters.', description_ro: 'Pictori.', sort_order: 3 }))
      .toEqual({ descriptionEn: 'Painters.', descriptionRo: 'Pictori.', sortOrder: 3 });
  });

  it('what a column holds stays as it was written', () => {
    const moments = [{ chapter: 0, when_en: '1383' }];
    expect(fromRow<Article>({ moments }).moments).toBe(moments);
  });
});

describe('answers', () => {
  it('an error is thrown, no rows is an empty list', () => {
    expect(() => rowsOf({ data: null, error: new Error('refused') })).toThrow('refused');
    expect(rowsOf({ data: null, error: null })).toEqual([]);
  });

  it('a long list is read to its end, a page at a time', async () => {
    const all = Array.from({ length: 5 }, (_, i) => ({ id: i }));
    const windows: number[][] = [];
    const rows = await fetchAllRows(async (from, to) => {
      windows.push([from, to]);
      return { data: all.slice(from, to + 1), error: null };
    }, { pageSize: 2 });
    expect(rows).toEqual(all);
    expect(windows).toEqual([[0, 1], [2, 3], [4, 5]]);
  });

  it('a page that fails fails the list: half of it would pass for all of it', async () => {
    const page = async (from: number) => (from ? { data: null, error: new Error('lost') } : { data: [1, 2], error: null });
    await expect(fetchAllRows(page, { pageSize: 2 })).rejects.toThrow('lost');
  });
});

describe('a change that touched no row is a failure, not a success', () => {
  // PostgREST answers an update or delete that matched nothing with 204; the
  // editors used to read that as "saved".
  it('requireRows throws on no rows and passes on enough', () => {
    expect(() => requireRows([], 'story')).toThrow(NoRowChangedError);
    expect(() => requireRows(null, 'note')).toThrow('no longer exists');
    expect(() => requireRows([{ id: 'a' }], 'story')).not.toThrow();
    expect(() => requireRows([{ id: 'a' }], 'stories', 2)).toThrow(NoRowChangedError);
    expect(() => requireRows([{ id: 'a' }, { id: 'b' }], 'stories', 2)).not.toThrow();
  });

  it('says so in the language of the page', () => {
    window.history.replaceState({}, '', '/ro/admin');
    expect(() => requireRows([], 'shelf')).toThrow('Nu s-a salvat nimic: acest raft nu mai există');
    window.history.replaceState({}, '', '/');
  });
});
