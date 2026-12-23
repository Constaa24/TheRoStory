import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeClient, step, type Asked } from '@/test/fake-client';

const db = fakeClient();
vi.mock('./client', () => ({
  supabase: {
    from: (table: string) => db.from(table),
    rpc: (name: string, args: object) => (db.from(name) as { asking: (args: object) => unknown }).asking(args),
  },
}));
const {
  fetchArchiveIndex, fetchArticlesPage, fetchArticleText, fetchCategories, fetchJourneyStop, fetchRandomArticle, fetchRelatedArticles,
  invalidatePublicContentCache, searchArticles,
} = await import('./archive');

const at = (path: string) => window.history.replaceState({}, '', path);
const columns = (q: Asked) => String(step(q, 'select')![0]).split(/,\s*/);

beforeEach(() => {
  db.asked.length = 0;
  db.reply = () => ({ data: [] });
  invalidatePublicContentCache();
});
afterEach(() => at('/'));

describe("a list's texts", () => {
  it("come in the reader's language only", async () => {
    db.reply = () => ({ data: [{ id: 'a', title_en: 'The mill', content_en: 'Once' }], count: 40 });
    expect(await fetchArticlesPage(2, 12, 'c1', 5)).toEqual({ articles: [{ id: 'a', titleEn: 'The mill', contentEn: 'Once' }], total: 40 });
    expect(db.asked).toHaveLength(1);
    expect(columns(db.asked[0])).toContain('content_en');
    expect(columns(db.asked[0])).not.toContain('content_ro');
    expect(step(db.asked[0], 'range')).toEqual([17, 28]);
  });

  it('a story not written in it yet brings its other text', async () => {
    at('/ro');
    db.reply = (q) => (columns(q).includes('content_ro')
      ? { data: [{ id: 'a', content_ro: 'Odată' }, { id: 'b', content_ro: ' ' }] }
      : { data: [{ id: 'b', content_en: 'Once' }] });
    const { articles } = await fetchArticlesPage(1, 12);
    expect(articles).toEqual([{ id: 'a', contentRo: 'Odată' }, { id: 'b', contentRo: ' ', contentEn: 'Once' }]);
    expect(step(db.asked[1], 'in')).toEqual(['id', ['b']]);
    expect(columns(db.asked[1])).toEqual(['id', 'content_en']);
  });

  it('and does without it when that fails', async () => {
    db.reply = (q) => (columns(q).includes('content_en') ? { data: [{ id: 'a', content_en: '' }] } : { error: new Error('lost') });
    expect(await fetchArticleText('a')).toEqual({ id: 'a', contentEn: '' });
  });

  it('a list that fails is an error, not an empty archive', async () => {
    db.reply = () => ({ error: new Error('lost') });
    await expect(fetchArticlesPage(1, 12)).rejects.toThrow('lost');
  });
});

describe('kept answers', () => {
  it('two pages asking at once ask once', async () => {
    db.reply = () => ({ data: [{ id: 'c1', name_en: 'Mills' }] });
    const [one, two] = await Promise.all([fetchCategories(), fetchCategories()]);
    expect(one).toEqual([{ id: 'c1', nameEn: 'Mills' }]);
    expect(two).toBe(one);
    await fetchCategories();
    expect(db.asked).toHaveLength(1);
  });

  it('a change on the desk is seen at once', async () => {
    await fetchCategories();
    db.reply = () => ({ data: [{ id: 'c2' }] });
    invalidatePublicContentCache();
    expect(await fetchCategories()).toEqual([{ id: 'c2' }]);
  });

  it('a failure is not kept', async () => {
    db.reply = () => ({ error: new Error('lost') });
    await expect(fetchCategories()).rejects.toThrow('lost');
    db.reply = () => ({ data: [{ id: 'c1' }] });
    expect(await fetchCategories()).toHaveLength(1);
  });
});

describe('a story at random', () => {
  const index = (...ids: string[]) => { db.reply = () => ({ data: ids.map((id) => ({ id })) }); };

  it('is never the one being read, in either language', async () => {
    index('a', 'b');
    for (const path of ['/article/a', '/ro/article/a']) {
      at(path);
      for (let i = 0; i < 20; i++) expect(await fetchRandomArticle()).toMatchObject({ id: 'b' });
    }
    expect(db.asked).toHaveLength(1);
  });

  it('is none when there is no other', async () => {
    at('/article/a');
    index('a');
    expect(await fetchRandomArticle()).toBeNull();
  });
});

describe('the search', () => {
  const words = (q: Asked) => (step(q, 'asking')?.[0] as { p_query: string } | undefined)?.p_query;
  /** The archive: `listed` answers a list of one kind, `found` a search for these words. */
  const archive = (listed: object[], found: Record<string, object[]> = {}) => {
    db.reply = (q) => ({ data: q.table === 'search_articles' ? found[words(q)!] ?? [] : listed });
  };
  const ids = async (query: string, limit?: number) => (await searchArticles(query, limit)).map((a) => a.id);

  it('asks for the words as they were typed', async () => {
    archive([], { 'Marasesti 1917': [{ id: 'a' }] });
    expect(await ids('  Marasesti 1917 ')).toEqual(['a']);
    expect(db.asked.map((q) => step(q, 'asking'))).toEqual([[{ p_query: 'Marasesti 1917', p_limit: 6 }]]);
    expect(await ids('ma')).toEqual([]);
    expect(db.asked).toHaveLength(1);
  });

  it.each([
    ['Poem', 'text', 'subtype.eq.poetry'],
    ['poezii', 'text', 'subtype.eq.poetry'],
    ['a short story', 'text', 'subtype.eq.short_story'],
    ['povestiri', 'text', 'subtype.eq.short_story'],
    ['Eseu', 'text', 'subtype.is.null,subtype.eq.essay'],
    ['visual  essays', 'carousel', undefined],
    ['eseu vizual', 'carousel', undefined],
    ['film', 'video', undefined],
  ])('"%s" brings the stories of that kind', async (query, type, subtype) => {
    archive([{ id: 'one' }]);
    expect(await ids(query)).toEqual(['one']);
    const list = db.asked.find((q) => q.table === 'articles')!;
    expect(list.steps).toContainEqual(['eq', 'is_published', true]);
    expect(list.steps).toContainEqual(['eq', 'type', type]);
    expect(step(list, 'or')?.[0]).toBe(subtype);
  });

  it('puts them before the stories that only use the word, each once', async () => {
    archive([{ id: 'f1' }, { id: 'f2' }], { film: [{ id: 'mentions' }, { id: 'f2' }, { id: 'also' }] });
    expect(await ids('film')).toEqual(['f1', 'f2', 'mentions', 'also']);
    expect(await ids('film', 3)).toEqual(['f1', 'f2', 'mentions']);
  });

  it('looks for the other words among them', async () => {
    archive([], { eminescu: [
      { id: 'essay', type: 'text', subtype: null }, { id: 'poem', type: 'text', subtype: 'poetry' }, { id: 'film', type: 'video' },
    ] });
    expect(await ids('poem Eminescu')).toEqual(['poem']);
    expect(await ids('Eminescu essay')).toEqual(['essay']);
    expect(await ids('film Eminescu')).toEqual(['film']);
  });

  it('a word that only looks like a kind is just a word', async () => {
    archive([{ id: 'none' }], { filmmaker: [{ id: 'a' }] });
    expect(await ids('filmmaker')).toEqual(['a']);
    expect(db.asked.every((q) => q.table === 'search_articles')).toBe(true);
  });

  it('that fails is an error, not "no stories found"', async () => {
    db.reply = () => ({ error: new Error('lost') });
    await expect(searchArticles('poem')).rejects.toThrow('lost');
  });
});

describe('what to read next', () => {
  it('fills up from the other shelves, and from stories on none', async () => {
    db.reply = (q) => ({ data: step(q, 'eq')?.[0] === 'is_published' && q.steps.some(([n, col]) => n === 'eq' && col === 'category_id')
      ? [{ id: 'same', content_en: 'x' }]
      : [{ id: 'other', content_en: 'x' }, { id: 'loose', content_en: 'x' }] });
    expect((await fetchRelatedArticles('a', 'c1', 3)).map((s) => s.id)).toEqual(['same', 'other', 'loose']);
    expect(step(db.asked[1], 'or')).toEqual(['category_id.is.null,category_id.neq.c1']);
    expect(step(db.asked[1], 'limit')).toEqual([2]);
  });
});

describe("a story's place on a journey", () => {
  beforeEach(() => {
    db.reply = () => ({
      data: [{
        id: 'j', title_en: 'Mills', is_published: true,
        journey_stops: [
          { article_id: 'c', position: 3, articles: { id: 'c', title_en: 'Third' } },
          { article_id: 'a', position: 1, articles: { id: 'a', title_en: 'First' } },
          { article_id: 'b', position: 2, articles: { id: 'b', title_en: 'Second' } },
        ],
      }],
    });
  });

  it('is told by its stops in walking order, whatever order they arrive in', async () => {
    const stop = (await fetchJourneyStop('b'))!;
    expect(stop.journey).toMatchObject({ id: 'j', titleEn: 'Mills', stops: ['a', 'b', 'c'] });
    expect([stop.index, stop.prev?.titleEn, stop.next?.titleEn]).toEqual([1, 'First', 'Third']);
    expect((await fetchJourneyStop('c'))!.next).toBeNull();
    expect(db.asked).toHaveLength(1);
  });

  it('is nothing for a story on none', async () => {
    expect(await fetchJourneyStop('elsewhere')).toBeNull();
  });
});

it('the archive index holds a line for each story, not its text', async () => {
  await fetchArchiveIndex();
  expect(columns(db.asked[0])).toEqual(['id', 'category_id', 'location', 'title_en', 'title_ro']);
});
