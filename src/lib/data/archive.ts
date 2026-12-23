/**
 * Reading the archive: the shelves, the lists of stories, search, the
 * journeys and one story whole. Published stories only, whoever is asking;
 * the desk and the editors have readers of their own (desk.ts, save-story.ts).
 */
import { pageLanguage } from '../locale';
import { supabase } from './client';
import { fetchAllRows, fromRow, fromRows, rowsOf, type Row } from './rows';
import type { Article, ArticleCard, ArticleSubtype, Category, Journey } from './story';

// ---------------------------------------------------------- kept answers

const KEEP_MS = 5 * 60 * 1000;
const forgetters: (() => void)[] = [];

/**
 * A question whose answer is kept for five minutes. The request itself is
 * shared, not only its answer: the footer and the page ask for the shelves
 * at the same moment on every visit. A failure isn't kept: the next page
 * asks again.
 */
const keep = <T>(ask: () => Promise<T>): (() => Promise<T>) => {
  let last: { at: number; answer: Promise<T> } | null = null;
  forgetters.push(() => { last = null; });
  return () => {
    if (last && Date.now() - last.at < KEEP_MS) return last.answer;
    const mine = { at: Date.now(), answer: ask() };
    last = mine;
    mine.answer.catch(() => { if (last === mine) last = null; });
    return mine.answer;
  };
};

/** Forgets every kept answer. The desk and the editors call this after a change. */
export const invalidatePublicContentCache = (): void => forgetters.forEach((forget) => forget());

// ------------------------------------------------------------- the lists

/** What a card draws. Never the text: see withText. */
const CARD =
  'id, title_en, title_ro, type, subtype, media_url, poster_url, media_urls, location, category_id, created_at, '
  + 'lat, lng, place_name_en, place_name_ro, year_start, year_end, era_label_en, era_label_ro, timeless';

/**
 * Published stories, newest first. `created_at` is not unique (an import, two
 * quick saves) and Postgres makes no promise about tied rows: without the id
 * as well, a story could turn up on two pages of a list, or on none.
 */
const newestFirst = (columns: string, options?: { count: 'exact' }) =>
  supabase
    .from('articles')
    .select(columns, options)
    .eq('is_published', true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });

const textColumn = (lang = pageLanguage()) => `content_${lang}`;

/** A card's columns with the story's text, for the cards that show its first line and how long it takes to read. */
export const cardWithText = (): string => `${CARD}, ${textColumn()}`;

/**
 * Those rows as cards. The text is asked for in the reader's language alone,
 * since both would double every list. A story that hasn't been written in it
 * yet shows its other text (see localizedContent), which is fetched here.
 */
export const withText = async (rows: Row[]): Promise<ArticleCard[]> => {
  const other = textColumn(pageLanguage() === 'ro' ? 'en' : 'ro');
  const blank = rows.filter((r) => !(r[textColumn()] as string | null)?.trim()).map((r) => r.id);
  if (!blank.length) return fromRows(rows);
  // Without it the card is only missing its first line.
  const { data } = await supabase.from('articles').select(`id, ${other}`).in('id', blank);
  const texts = new Map(((data ?? []) as unknown as Row[]).map((r) => [r.id, r]));
  return fromRows(rows.map((r) => ({ ...r, ...texts.get(r.id) })));
};

/** Every shelf, in the order the desk sets, then by name for any ties. */
export const fetchCategories = keep(async (): Promise<Category[]> =>
  fromRows(rowsOf(await supabase
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name_en', { ascending: true }))));

/** How many published stories each shelf holds. */
export const fetchArticleCategoryCounts = keep(async (): Promise<Record<string, number>> => {
  const rows = await fetchAllRows<{ category_id: string | null }>((from, to) =>
    supabase.from('articles').select('category_id').eq('is_published', true).order('id', { ascending: true }).range(from, to));
  const counts: Record<string, number> = {};
  for (const { category_id: shelf } of rows) if (shelf) counts[shelf] = (counts[shelf] ?? 0) + 1;
  return counts;
});

export type ArchiveEntry = Pick<Article, 'id' | 'categoryId' | 'location' | 'titleEn' | 'titleRo'>;

/** A line for every published story, newest first: what the front page counts and its ticker names. */
export const fetchArchiveIndex = keep(async (): Promise<ArchiveEntry[]> =>
  fromRows(await fetchAllRows((from, to) => newestFirst('id, category_id, location, title_en, title_ro').range(from, to))));

/** A published story picked at random, never the one being read. */
export const fetchRandomArticle = async (): Promise<{ id: string } | null> => {
  const others = (await fetchArchiveIndex()).filter(({ id }) => !window.location.pathname.endsWith(`/article/${id}`));
  return others[Math.floor(Math.random() * others.length)] ?? null;
};

/** Every published story, for the Atlas. One without a county belongs there too: on the timeline and in the list. */
export const fetchAtlasArticles = async (): Promise<ArticleCard[]> =>
  fromRows(await fetchAllRows((from, to) => newestFirst(CARD).range(from, to)));

/** One story's text, asked for when its card is opened on the Atlas: the map itself never pays for any. */
export const fetchArticleText = async (id: string): Promise<Pick<ArticleCard, 'contentEn' | 'contentRo'>> => {
  const { data, error } = await supabase.from('articles').select(`id, ${textColumn()}`).eq('id', id).eq('is_published', true);
  return (await withText(rowsOf({ data, error })))[0] ?? {};
};

export const fetchArticlesPage = async (
  page: number,
  pageSize: number,
  categoryId?: string | null,
  /** Rows to pass over before page 1 starts (Home shows the newest five above its grid). */
  skip = 0,
): Promise<{ articles: ArticleCard[]; total: number }> => {
  const start = skip + (page - 1) * pageSize;
  let query = newestFirst(cardWithText(), { count: 'exact' });
  if (categoryId) query = query.eq('category_id', categoryId);
  const answer = await query.range(start, start + pageSize - 1);
  return { articles: await withText(rowsOf(answer)), total: answer.count ?? 0 };
};

/** Others from the same county: the story page's "nearby" card. */
export const fetchNearbyArticles = async (county: string, exceptId: string, limit = 2): Promise<ArticleCard[]> =>
  fromRows(rowsOf(await newestFirst(CARD).eq('location', county).neq('id', exceptId).limit(limit)));

/** What to read next: the newest from the same shelf, then from the others until there are enough. */
export const fetchRelatedArticles = async (exceptId: string, shelf: string | null | undefined, limit = 3): Promise<ArticleCard[]> => {
  const others = () => newestFirst(cardWithText()).neq('id', exceptId);
  const same = shelf ? rowsOf(await others().eq('category_id', shelf).limit(limit)) : [];
  if (same.length >= limit) return withText(same);
  // `neq` alone would drop the stories that sit on no shelf: NULL is never "not equal".
  const rest = shelf ? others().or(`category_id.is.null,category_id.neq.${shelf}`) : others();
  return withText([...same, ...rowsOf(await rest.limit(limit - same.length))]);
};

/** How many times each of these stories has been read (a shelf's "Most read" order). Missing means none. */
export const fetchViewCounts = async (ids: string[]): Promise<Record<string, number>> => {
  if (!ids.length) return {};
  const rows = rowsOf(await supabase.from('article_views').select('article_id, view_count').in('article_id', ids));
  return Object.fromEntries(rows.map((r) => [r.article_id, r.view_count || 0])) as Record<string, number>;
};

// ---------------------------------------------------------------- search

/**
 * The shortest search that is sent. One or two letters match nearly every
 * story, and the box searches as it is typed in. search_articles() holds to
 * the same number; the box names it instead of claiming "no results".
 */
export const SEARCH_MIN_LENGTH = 3;

/** A kind of story as the database keeps it. An essay's subtype may be missing. */
type Kind = { type: Article['type']; subtype?: ArticleSubtype };

/**
 * What readers call each kind, in either language. The longer names come
 * first: a "visual essay" is not an essay.
 */
const KIND_NAMES: [Kind, string[]][] = [
  [{ type: 'carousel' }, ['visual essays', 'visual essay', 'eseuri vizuale', 'eseu vizual']],
  [{ type: 'text', subtype: 'short_story' }, ['short stories', 'short story', 'povestiri', 'povestire']],
  [{ type: 'text', subtype: 'poetry' }, ['poems', 'poem', 'poetry', 'poeme', 'poezii', 'poezie']],
  [{ type: 'video' }, ['films', 'film', 'filme', 'movies', 'movie', 'videos', 'video']],
  [{ type: 'text', subtype: 'essay' }, ['essays', 'essay', 'eseuri', 'eseu']],
];

/** The kind a search names, and its other words: "poem Eminescu" is a poem, and "eminescu". */
const kindIn = (query: string): { kind: Kind; rest: string } | null => {
  const words = ` ${query.toLowerCase().replace(/\s+/g, ' ')} `;
  for (const [kind, names] of KIND_NAMES) {
    const name = names.find((n) => words.includes(` ${n} `));
    if (name) return { kind, rest: words.replace(` ${name} `, ' ').trim() };
  }
  return null;
};

const newestOfKind = async ({ type, subtype }: Kind, limit: number): Promise<ArticleCard[]> => {
  const ofType = newestFirst(CARD).eq('type', type);
  const ofKind = subtype ? ofType.or(subtype === 'essay' ? 'subtype.is.null,subtype.eq.essay' : `subtype.eq.${subtype}`) : ofType;
  return fromRows(rowsOf(await ofKind.limit(limit)));
};

/**
 * Published stories with every one of these words, whatever their accents:
 * "Marasesti" finds "Mărășești". The database does the matching
 * (search_articles), because PostgREST's own filters can't fold accents.
 */
const withWords = async (words: string, limit: number): Promise<ArticleCard[]> =>
  fromRows(rowsOf(await supabase.rpc('search_articles', { p_query: words, p_limit: limit })));

/**
 * What the search box finds. A story's text doesn't say what kind it is, so
 * a search that names one ("poem", "film Brașov") is given the stories of
 * that kind first, then any others with those words.
 */
export const searchArticles = async (query: string, limit = 6): Promise<ArticleCard[]> => {
  const q = query.trim();
  if (q.length < SEARCH_MIN_LENGTH) return [];
  const named = kindIn(q);
  if (!named) return withWords(q, limit);
  const { kind, rest } = named;
  const isOfKind = (a: ArticleCard) => a.type === kind.type && (!kind.subtype || (a.subtype || 'essay') === kind.subtype);
  const [ofKind, others] = await Promise.all([
    rest.length < SEARCH_MIN_LENGTH
      ? newestOfKind(kind, limit)
      : withWords(rest, 50).then((found) => found.filter(isOfKind)),
    withWords(q, limit),
  ]);
  return [...new Map([...ofKind, ...others].map((a) => [a.id, a])).values()].slice(0, limit);
};

// -------------------------------------------------------------- journeys

type StopRow = { article_id: string; position: number; articles?: Row | null };

export const JOURNEY_COLUMNS = 'id, title_en, title_ro, intro_en, intro_ro, sort_order, is_published';

export const toJourney = ({ journey_stops: stops, ...row }: Row): Journey => ({
  ...fromRow<Omit<Journey, 'stops'>>(row),
  stops: ((stops ?? []) as StopRow[]).slice().sort((a, b) => a.position - b.position).map((s) => s.article_id),
});

const publishedJourneys = (stops: string) =>
  supabase
    .from('journeys')
    .select(`${JOURNEY_COLUMNS}, journey_stops(${stops})`)
    .eq('is_published', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

/**
 * Published journeys, their stops in walking order. The database only gives
 * the stops whose story is published, so a draft never leaves a gap.
 */
export const fetchJourneys = async (): Promise<Journey[]> =>
  rowsOf(await publishedJourneys('article_id, position')).map(toJourney);

/** The same with a card for every stop, by story id. In one request, so the strip at the top of a story is complete when it is first drawn. */
export const fetchJourneysWithCards = keep(async (): Promise<{ journey: Journey; cards: Map<string, ArticleCard> }[]> =>
  rowsOf(await publishedJourneys(`article_id, position, articles(${CARD})`)).map((row) => ({
    journey: toJourney(row),
    cards: new Map(((row.journey_stops ?? []) as StopRow[]).flatMap((s) =>
      s.articles ? [[s.article_id, fromRow<ArticleCard>(s.articles)] as const] : [])),
  })));

/** A story's place on a journey: its position, and the stops either side. */
export type JourneyStop = {
  journey: Journey;
  /** 0-based. */
  index: number;
  prev: ArticleCard | null;
  next: ArticleCard | null;
};

/** Where a story sits on a published journey, or null when it is on none. */
export const fetchJourneyStop = async (articleId: string): Promise<JourneyStop | null> => {
  const found = (await fetchJourneysWithCards()).find(({ journey }) => journey.stops.includes(articleId));
  if (!found) return null;
  const { journey, cards } = found;
  const index = journey.stops.indexOf(articleId);
  return { journey, index, prev: cards.get(journey.stops[index - 1]) ?? null, next: cards.get(journey.stops[index + 1]) ?? null };
};

// ------------------------------------------------------------- one story

/** A published story, whole; null when there is none by that id. */
export const fetchPublicArticle = async (id: string): Promise<{ article: Article | null; views: number }> => {
  const [story, count] = await Promise.all([
    supabase.from('articles').select('*').eq('id', id).eq('is_published', true).maybeSingle(),
    supabase.from('article_views').select('view_count').eq('article_id', id).maybeSingle(),
  ]);
  if (story.error) throw story.error;
  // A story is worth reading without knowing how many have.
  return { article: story.data ? fromRow<Article>(story.data) : null, views: count.data?.view_count ?? 0 };
};

/**
 * A story requested at boot, before React gets to the story page.
 *
 * The page is lazy-loaded, and React keeps a lazy page's loading spinner up
 * for at least 300 ms, so the page only asked for its story about 300 ms
 * after its code had arrived, and the cover (the largest thing on screen)
 * waited behind that request. main.tsx now starts the request as soon as the
 * app boots, for the story in the address bar, and the page takes it over
 * when it mounts. Each request is taken once and expires after 30 s, so
 * coming back to the story later always fetches it fresh.
 */
const prefetched = new Map<string, { at: number; request: ReturnType<typeof fetchPublicArticle> }>();
const PREFETCH_TTL_MS = 30_000;

export const prefetchPublicArticle = (id: string): void => {
  if (prefetched.has(id)) return;
  const request = fetchPublicArticle(id);
  // The page handles a failure when it takes the request over. This only
  // keeps a failure from being reported as unhandled if the reader leaves first.
  request.catch(() => {});
  prefetched.set(id, { at: Date.now(), request });
  // The journey it may be a stop on, alongside: the strip naming it sits
  // above the title, so arriving late would push the story down.
  fetchJourneyStop(id).catch(() => {});
};

export const takePrefetchedArticle = (id: string): ReturnType<typeof fetchPublicArticle> | undefined => {
  const entry = prefetched.get(id);
  prefetched.delete(id);
  return entry && Date.now() - entry.at < PREFETCH_TTL_MS ? entry.request : undefined;
};

/** Counts a reader's visit, once per story and tab. */
export const incrementView = async (articleId: string): Promise<void> => {
  try {
    const key = `rostory_viewed_${articleId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // No storage: count it anyway.
  }
  // Through an Edge Function, which limits how often one address can count;
  // the database refuses the visitor's own calls to increment_article_view.
  const { error } = await supabase.functions.invoke('increment-view', { body: { articleId } });
  if (error) console.warn('The visit was not counted:', error);
};
