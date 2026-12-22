import { createClient } from '@supabase/supabase-js';
import { isAbortError } from './utils';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase URL or Anon Key is missing. Please check your environment variables.');
}

/**
 * PKCE, not the default implicit flow. With the implicit flow any page
 * accepts `#access_token=…` in its address and signs the visitor in as the
 * token's owner (a link someone else crafted would put a reader into the
 * attacker's account, where their notes and saved stories would go). PKCE
 * only accepts a code that this browser asked for. The price: an email link
 * must be opened in the browser that requested it; AuthCallback says so.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { flowType: 'pkce' } });

/**
 * Every row a query matches, a page at a time.
 *
 * PostgREST caps a response at the project's `max-rows` (1,000) whatever
 * `.limit()` asks for, and cuts it short without an error, so anything that
 * can grow past that (the desk's daily reads, view counts, notes) has to
 * page. `page(from, to)` builds the query for one window: it must apply
 * `.range(from, to)` to a total order, ending in a unique column, so
 * consecutive windows neither overlap nor skip a row.
 */
export const fetchAllRows = async <T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  { pageSize = 1000, maxPages = 100 }: { pageSize?: number; maxPages?: number } = {}
): Promise<T[]> => {
  const rows: T[] = [];
  for (let i = 0; i < maxPages; i++) {
    const from = i * pageSize;
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
};

/** The language the reader is in: the URL decides (the Romanian site lives under /ro). */
const uiLang = (): 'en' | 'ro' =>
  typeof window !== 'undefined' && /^\/ro(\/|$)/.test(window.location.pathname) ? 'ro' : 'en';
const say = (en: string, ro: string): string => (uiLang() === 'ro' ? ro : en);

/**
 * PostgREST answers an update or delete that matched no row with a plain
 * success. A save into a story deleted elsewhere, or one the writer may no
 * longer touch (row-level security hides it), then looked as if it had worked
 * and the editor closed over lost work. Writes ask for the changed rows back
 * and pass them here: none is a failure.
 */
export class NoRowChangedError extends Error {
  constructor(what: 'story' | 'note' | 'journey' | 'shelf' | 'stories' = 'story') {
    super(
      say(
        `Nothing was saved: this ${what === 'stories' ? 'selection' : what} no longer exists, or you are no longer allowed to change it.`,
        `Nu s-a salvat nimic: ${what === 'story' ? 'această poveste' : what === 'note' ? 'această notă' : what === 'journey' ? 'acest traseu' : what === 'shelf' ? 'acest raft' : 'această selecție'} nu mai există sau nu mai ai dreptul să ${what === 'journey' || what === 'shelf' ? 'îl' : 'o'} modifici.`,
      ),
    );
    this.name = 'NoRowChangedError';
  }
}
export const requireRows = (
  data: unknown[] | null | undefined,
  what: ConstructorParameters<typeof NoRowChangedError>[0] = 'story',
  expected = 1,
): void => {
  if (!data || data.length < expected) throw new NoRowChangedError(what);
};

/**
 * Where every picture, film and subtitle file lives: this project's public
 * storage. The site's Content-Security-Policy (vercel.json) loads media from
 * Supabase only, so a story pointing anywhere else saves without complaint
 * and then shows a broken picture to every reader.
 */
const STORAGE_PUBLIC_PREFIX = supabaseUrl ? `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/` : '';

/** Whether a media URL is a file in the archive's own storage (empty counts as fine: no media). */
export const isArchiveMediaUrl = (url: string | null | undefined): boolean => {
  const u = (url || '').trim();
  if (!u) return true;
  // Without a configured project (unit tests) only the scheme can be checked.
  return STORAGE_PUBLIC_PREFIX ? u.startsWith(STORAGE_PUBLIC_PREFIX) : /^https:\/\//i.test(u);
};

/** What the editors say beside a pasted link that isn't one of the archive's files. */
export const foreignMediaMessage = (language: 'en' | 'ro'): string =>
  language === 'en'
    ? 'Only files uploaded to the archive can be shown on the site. Upload the file instead of pasting a link to it.'
    : 'Pe site pot apărea doar fișierele încărcate în arhivă. Încarcă fișierul în loc să lipești un link către el.';

// ---- Column name mapping utilities ----

const COLUMN_MAP: Record<string, string> = {
  nameEn: 'name_en',
  nameRo: 'name_ro',
  titleEn: 'title_en',
  titleRo: 'title_ro',
  contentEn: 'content_en',
  contentRo: 'content_ro',
  categoryId: 'category_id',
  mediaUrl: 'media_url',
  posterUrl: 'poster_url',
  userId: 'user_id',
  isPublished: 'is_published',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  articleId: 'article_id',
  userDisplayName: 'user_display_name',
  displayName: 'display_name',
  avatarUrl: 'avatar_url',
  location: 'location',
  mediaUrls: 'media_urls',
  mediaCaptions: 'media_captions',
  placeNameEn: 'place_name_en',
  placeNameRo: 'place_name_ro',
  yearStart: 'year_start',
  yearEnd: 'year_end',
  eraLabelEn: 'era_label_en',
  eraLabelRo: 'era_label_ro',
  introEn: 'intro_en',
  introRo: 'intro_ro',
  sortOrder: 'sort_order',
  noteEn: 'note_en',
  noteRo: 'note_ro',
  subtitlesEnUrl: 'subtitles_en_url',
  subtitlesRoUrl: 'subtitles_ro_url',
  filmChapters: 'film_chapters',
  // The editorial desk (migration 20261110120000). A column missing here
  // keeps its snake_case name, and the camelCase field reads undefined.
  publishAt: 'publish_at',
  hiddenAt: 'hidden_at',
  // Migration 20261117120000.
  firstPublishedAt: 'first_published_at',
  descriptionEn: 'description_en',
  descriptionRo: 'description_ro',
};

const REVERSE_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(COLUMN_MAP).map(([k, v]) => [v, k])
);

function toSnakeCase(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[COLUMN_MAP[key] || key] = value;
  }
  return result;
}

export function toCamelCase<T>(obj: Record<string, unknown>): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[REVERSE_MAP[key] || key] = value;
  }
  return result as T;
}

export function toCamelCaseArray<T>(arr: Record<string, unknown>[]): T[] {
  return arr.map(item => toCamelCase<T>(item));
}

// ---- Types ----

export type Category = {
  id: string;
  nameEn: string;
  nameRo: string;
  slug: string;
  createdAt: string;
  // A shelf's description and its place in the site's order (migration
  // 20261110120000).
  descriptionEn?: string | null;
  descriptionRo?: string | null;
  sortOrder?: number;
};

export type MediaCaption = { en: string; ro: string };

/** A chapter of a film: where it starts, in seconds, and its title. */
export type FilmChapter = { t: number; en?: string; ro?: string };

/**
 * A dated point in a text story, tied to one chapter: "1383 · The first
 * stones". Keys are stored as written (snake_case) inside the JSON column.
 */
export type StoryMoment = {
  chapter: number;
  when_en?: string;
  when_ro?: string;
  label_en?: string;
  label_ro?: string;
};

// Subtype is a rendering hint for `text` articles only. NULL/undefined is
// treated as 'essay' so existing rows render unchanged.
export type ArticleSubtype = 'essay' | 'poetry' | 'short_story';

export type Article = {
  id: string;
  titleEn: string;
  titleRo: string;
  contentEn: string;
  contentRo: string;
  categoryId: string;
  mediaUrl?: string;
  posterUrl?: string;
  userId: string;
  isPublished: boolean;
  type: 'text' | 'video' | 'carousel';
  subtype?: ArticleSubtype | null;
  mediaUrls?: string[];
  mediaCaptions?: MediaCaption[];
  location?: string;
  // Atlas place and date (migration 20261031120000). Absent — not merely
  // null — on rows read before that migration ran.
  lat?: number | null;
  lng?: number | null;
  placeNameEn?: string | null;
  placeNameRo?: string | null;
  yearStart?: number | null;
  yearEnd?: number | null;
  eraLabelEn?: string | null;
  eraLabelRo?: string | null;
  timeless?: boolean;
  // Optional "About this story" note (migration 20261101090000).
  noteEn?: string | null;
  noteRo?: string | null;
  // Films: subtitles and chapters. Text stories: dated moments (migration
  // 20261102140000). Absent on rows read before it ran.
  subtitlesEnUrl?: string | null;
  subtitlesRoUrl?: string | null;
  filmChapters?: FilmChapter[] | null;
  moments?: StoryMoment[] | null;
  /** A draft's scheduled publication time (migration 20261110120000). */
  publishAt?: string | null;
  /**
   * When the story first went public (migration 20261117120000); null for a
   * story never published. Its first publication also sets createdAt, the
   * date readers see.
   */
  firstPublishedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
};

/**
 * The date readers see on a story that has already been published, or null
 * for one that hasn't: the database dates a story the moment it first goes
 * public (or its scheduled time), not when its draft was begun. A row read
 * before migration 20261117120000 has no firstPublishedAt; then a published
 * story counts as dated.
 */
export const publicationDate = (a: Pick<Article, 'createdAt' | 'isPublished' | 'firstPublishedAt'>): string | null =>
  a.firstPublishedAt !== undefined
    ? (a.firstPublishedAt ? a.createdAt : null)
    : (a.isPublished ? a.createdAt : null);

/** A curated walk through stories, shown on the Atlas. */
export type Journey = {
  id: string;
  titleEn: string;
  titleRo: string;
  introEn: string;
  introRo: string;
  sortOrder: number;
  isPublished: boolean;
  /** Article ids in walking order. */
  stops: string[];
};

export type Comment = {
  id: string;
  articleId: string;
  userId: string;
  userDisplayName?: string;
  content: string;
  createdAt: string;
  /** Hidden by the editors: then only its writer and admins see it. */
  hiddenAt?: string | null;
  /** Written by the site's own people; the database decides. */
  byStaff?: boolean;
};

export type AdminUserSummary = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  role: 'admin' | 'writer' | 'reader';
  createdAt: string;
  emailVerified: boolean;
  /** Suspended from the desk: can't sign in until restored. */
  suspended: boolean;
};

type AdminUsersPage = {
  users: AdminUserSummary[];
  page: number;
  perPage: number;
  total: number | null;
  hasMore: boolean;
};

// ---- Localization utility ----

export const getLocalized = (obj: Record<string, unknown>, field: string, lang: 'en' | 'ro'): string => {
  const localizedKey = `${field}${lang === 'en' ? 'En' : 'Ro'}`;
  return String(obj[localizedKey] ?? obj[field] ?? '');
};

// ---- Constants and Parsers ----

export const CHAPTER_DELIMITER = "|||CHAPTER|||";

export const parseChapters = (content: string): string[] => {
  if (!content) return [""];
  // No cap here — the chapter ceiling is enforced by the editor
  // (MAX_CHAPTERS in TextStoryCreate). Capping here silently dropped
  // chapters 6–10 from the round-trip even though the DB had them.
  return content.split(CHAPTER_DELIMITER);
};

// ---- Data Fetching ----

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Lightweight cache for the categories list. The footer mounts on every
// navigation and used to fire a fresh categories query each time; this caps
// it to one query per TTL window. Populated by fetchCategories().
let _categoriesCache: { time: number; request: Promise<Category[]> } | null = null;

// Lightweight cache for category article counts (category_id column only)
let _categoryCountsCache: { data: Record<string, number>; time: number } | null = null;

/** Invalidate cached public content (call after admin creates/edits/deletes content). */
export const invalidatePublicContentCache = () => {
  _categoriesCache = null;
  _categoryCountsCache = null;
  _archiveIndexCache = null;
  _journeyCardsCache = null;
};

/**
 * Fetches only the category_id column for all published articles and returns
 * a map of categoryId → count. Much lighter than fetching full articles.
 */
export const fetchArticleCategoryCounts = async (): Promise<Record<string, number>> => {
  if (_categoryCountsCache && Date.now() - _categoryCountsCache.time < CACHE_TTL) {
    return _categoryCountsCache.data;
  }

  // Paged with .range(): PostgREST silently truncates an unbounded select at
  // the project's `max-rows` (1000 by default), so the unpaged version began
  // under-reporting every category the moment the archive passed 1000
  // published stories — with no error to notice. Same approach as
  // scripts/generate-sitemap.mjs.
  const PAGE = 1000;
  const MAX_PAGES = 100; // 100k published articles; a guard, not a real limit
  const counts: Record<string, number> = {};

  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await supabase
      .from('articles')
      .select('category_id')
      .eq('is_published', true)
      // Ordered by the primary key so paging is deterministic. Postgres
      // guarantees no row order without an ORDER BY, so consecutive .range()
      // windows over an unordered query can overlap or skip rows — which
      // would silently miscount rather than just truncate.
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;

    const rows = (data || []) as { category_id: string }[];
    rows.forEach((row) => {
      counts[row.category_id] = (counts[row.category_id] || 0) + 1;
    });
    if (rows.length < PAGE) break;
  }

  _categoryCountsCache = { data: counts, time: Date.now() };
  return counts;
};

export type ArchiveEntry = Pick<Article, 'id' | 'categoryId' | 'location' | 'titleEn' | 'titleRo'>;

let _archiveIndexCache: { data: ArchiveEntry[]; time: number } | null = null;

/**
 * A one-line index of every published story, newest first: id, shelf,
 * county and title. What the storybook pages count and quote from ("25
 * stories, from 16 counties", a shelf's "Inside: …" line) without pulling
 * covers or content. Paged for the same reason as the counts above.
 */
export const fetchArchiveIndex = async (): Promise<ArchiveEntry[]> => {
  if (_archiveIndexCache && Date.now() - _archiveIndexCache.time < CACHE_TTL) {
    return _archiveIndexCache.data;
  }
  const PAGE = 1000;
  const MAX_PAGES = 100;
  const rows: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await supabase
      .from('articles')
      .select('id, category_id, location, title_en, title_ro')
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      // See PAGINATION_TIEBREAKER note above fetchArticlesPage.
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data || []) as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  const data = toCamelCaseArray<ArchiveEntry>(rows);
  _archiveIndexCache = { data, time: Date.now() };
  return data;
};

const PLACE_COLUMNS =
  'lat, lng, place_name_en, place_name_ro, year_start, year_end, era_label_en, era_label_ro, timeless';
const ATLAS_COLUMNS =
  `id, title_en, title_ro, type, subtype, media_url, poster_url, media_urls, location, category_id, created_at, ${PLACE_COLUMNS}`;

/**
 * Every published story with what the Atlas draws: title, format, cover,
 * county, and the exact place and dates when the story has them. Unlike the
 * old map, stories without a county are included too: a timeless myth told
 * across the country belongs on the timeline and in the list even with no
 * pin. `content_en` / `content_ro` are never selected; the card fetches one
 * story's excerpt on demand (fetchArticleExcerptSource).
 */
export const fetchAtlasArticles = async (): Promise<Article[]> => {
  // Paged: PostgREST caps unbounded selects at `max-rows` (1000 by default)
  // and truncates silently, which would quietly drop pins from the map.
  const PAGE = 1000;
  const MAX_PAGES = 50; // 50k stories; a guard, not a real limit

  const rows: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await supabase
      .from('articles')
      .select(ATLAS_COLUMNS)
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      // See PAGINATION_TIEBREAKER note above fetchArticlesPage.
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data || []) as unknown as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return toCamelCaseArray<Article>(rows);
};

/**
 * Both bodies of one published story, for the Atlas card's excerpt. One row
 * at a time and only when a reader opens that card, so the map itself never
 * pays for content.
 */
export const fetchArticleExcerptSource = async (id: string): Promise<{ en: string; ro: string } | null> => {
  const { data, error } = await supabase
    .from('articles')
    .select('content_en, content_ro')
    .eq('id', id)
    .eq('is_published', true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { en: data.content_en || '', ro: data.content_ro || '' };
};

type JourneyRow = Record<string, unknown> & {
  journey_stops?: { article_id: string; position: number }[] | null;
};

const toJourney = (row: JourneyRow): Journey => {
  const { journey_stops: stops, ...rest } = row;
  const base = toCamelCase<Omit<Journey, 'stops'>>(rest);
  return {
    ...base,
    stops: (stops || []).slice().sort((a, b) => a.position - b.position).map((s) => s.article_id),
  };
};

const JOURNEY_COLUMNS =
  'id, title_en, title_ro, intro_en, intro_ro, sort_order, is_published, journey_stops(article_id, position)';

/**
 * Published journeys with their stops in order. RLS only returns stops whose
 * story is published, so a draft never shows up as a gap mid-journey.
 */
export const fetchJourneys = async (): Promise<Journey[]> => {
  const { data, error } = await supabase
    .from('journeys')
    .select(JOURNEY_COLUMNS)
    .eq('is_published', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return ((data || []) as unknown as JourneyRow[]).map(toJourney);
};

/** Every journey, drafts included, for the dashboard. Admin-only by RLS. */
export const fetchAdminJourneys = async (): Promise<Journey[]> => {
  const { data, error } = await supabase
    .from('journeys')
    .select(JOURNEY_COLUMNS)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return ((data || []) as unknown as JourneyRow[]).map(toJourney);
};

export const JOURNEY_LIMITS = {
  ID_MAX: 60,
  TITLE_MAX: 120,
  INTRO_MAX: 600,
  STOPS_MAX: 50,
} as const;

/** The slug shape the journeys table enforces: lowercase words joined by hyphens. */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Creates or updates a journey and replaces its stops. `originalId` is the
 * id the journey was loaded with; a different `id` renames it (the stops
 * follow through ON UPDATE CASCADE).
 */
export const saveJourney = async (journey: Journey, originalId?: string): Promise<void> => {
  const titleEn = journey.titleEn.trim();
  const titleRo = journey.titleRo.trim();
  if (!SLUG_PATTERN.test(journey.id) || journey.id.length > JOURNEY_LIMITS.ID_MAX) {
    throw new Error('Journey id must be lowercase words joined by hyphens');
  }
  if (!titleEn || !titleRo) throw new Error('Both titles are required');
  assertLen(titleEn, JOURNEY_LIMITS.TITLE_MAX, 'Title (English)');
  assertLen(titleRo, JOURNEY_LIMITS.TITLE_MAX, 'Title (Romanian)');
  assertLen(journey.introEn, JOURNEY_LIMITS.INTRO_MAX, 'Intro (English)');
  assertLen(journey.introRo, JOURNEY_LIMITS.INTRO_MAX, 'Intro (Romanian)');
  if (journey.stops.length > JOURNEY_LIMITS.STOPS_MAX) {
    throw new Error(`Too many stops (max ${JOURNEY_LIMITS.STOPS_MAX})`);
  }
  if (new Set(journey.stops).size !== journey.stops.length) throw new Error('A story can appear only once per journey');

  const row = {
    id: journey.id,
    title_en: titleEn,
    title_ro: titleRo,
    intro_en: journey.introEn.trim(),
    intro_ro: journey.introRo.trim(),
    sort_order: journey.sortOrder,
    is_published: journey.isPublished,
  };
  if (originalId) {
    const { data, error } = await supabase.from('journeys').update(row).eq('id', originalId).select('id');
    if (error) throw error;
    requireRows(data, 'journey');
  } else {
    const { error } = await supabase.from('journeys').insert(row);
    if (error) throw error;
  }

  const { error: stopsError } = await supabase.rpc('set_journey_stops', {
    p_journey_id: journey.id,
    p_article_ids: journey.stops,
  });
  if (stopsError) {
    // A journey that was only just created and has no stops would sit in the
    // list half-made, and saving again would fail on its own id: take it back.
    if (!originalId) await supabase.from('journeys').delete().eq('id', journey.id);
    throw stopsError;
  }
};

export const deleteJourney = async (id: string): Promise<void> => {
  const { data, error } = await supabase.from('journeys').delete().eq('id', id).select('id');
  if (error) throw error;
  requireRows(data, 'journey');
};

/**
 * Slim columns used by listing surfaces (related-articles strip, future
 * editor previews). Excludes `content_en` / `content_ro` so we don't pull
 * ~10k chars per row when the consumer only renders title + cover.
 */
const ARTICLE_CARD_COLUMNS =
  'id, title_en, title_ro, type, subtype, media_url, poster_url, media_urls, location, category_id, user_id, is_published, created_at';

/** Card columns, with the place and date. */
const CARD_COLUMNS = `${ARTICLE_CARD_COLUMNS}, ${PLACE_COLUMNS}`;

/**
 * The same, with the text. The story page's small strips (nearby, journey
 * neighbours, related) hold two to five rows, and their cards say how long a
 * story takes to read and show its first line — both come from the text.
 * Without it every one of them said "1-minute read".
 */
const CARD_WITH_TEXT_COLUMNS = `${CARD_COLUMNS}, content_en, content_ro`;

/**
 * Published stories from the same county as the one being read — the story
 * page's "nearby" card. Newest first.
 */
export const fetchNearbyArticles = async (location: string, excludeId: string, limit = 2): Promise<Article[]> => {
  const { data, error } = await supabase
    .from('articles')
    .select(CARD_WITH_TEXT_COLUMNS)
    .eq('is_published', true)
    .eq('location', location)
    .neq('id', excludeId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return toCamelCaseArray<Article>((data || []) as unknown as Record<string, unknown>[]);
};

/** A story's place on a journey: the stops either side, as cards. */
export type JourneyStop = {
  journey: Journey;
  /** This story's position, 0-based. */
  index: number;
  prev: Article | null;
  next: Article | null;
};

let _journeyCardsCache: { time: number; request: Promise<{ journey: Journey; cards: Map<string, Article> }[]> } | null = null;

/**
 * Every published journey with its stops' cards, in one request (about 4 KB),
 * kept for a minute. One request, not journeys first and cards after, so the
 * strip at the top of a story is complete the first time it is drawn.
 */
const fetchJourneysWithCards = () => {
  if (_journeyCardsCache && Date.now() - _journeyCardsCache.time < CACHE_TTL) return _journeyCardsCache.request;
  const request = (async () => {
    const { data, error } = await supabase
      .from('journeys')
      .select(`id, title_en, title_ro, intro_en, intro_ro, sort_order, is_published, journey_stops(article_id, position, articles(${CARD_COLUMNS}))`)
      .eq('is_published', true)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;
    type StopRow = { article_id: string; articles: Record<string, unknown> | null };
    return ((data || []) as unknown as JourneyRow[]).map((row) => ({
      journey: toJourney(row),
      cards: new Map(((row.journey_stops || []) as unknown as StopRow[]).flatMap((s) => (s.articles ? [[s.article_id, toCamelCase<Article>(s.articles)] as const] : []))),
    }));
  })();
  const entry = { time: Date.now(), request };
  _journeyCardsCache = entry;
  // A failure is not worth remembering: the next story asks again.
  request.catch(() => { if (_journeyCardsCache === entry) _journeyCardsCache = null; });
  return request;
};

/** Where a story sits on a published journey, or null when it is on none. */
export const fetchJourneyStop = async (articleId: string): Promise<JourneyStop | null> => {
  const found = (await fetchJourneysWithCards()).find(({ journey }) => journey.stops.includes(articleId));
  if (!found) return null;
  const { journey, cards } = found;
  const index = journey.stops.indexOf(articleId);
  return { journey, index, prev: cards.get(journey.stops[index - 1]) ?? null, next: cards.get(journey.stops[index + 1]) ?? null };
};

/** Card rows for specific published stories. */
export const fetchArticleCardsByIds = async (ids: string[]): Promise<Article[]> => {
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from('articles')
    .select(CARD_WITH_TEXT_COLUMNS)
    .eq('is_published', true)
    .in('id', ids);
  if (error) throw error;
  return toCamelCaseArray<Article>((data || []) as unknown as Record<string, unknown>[]);
};

/**
 * Fetches up to `limit` published articles related to the given one.
 * Strategy: same-category first; if fewer than `limit` rows match, fill
 * the remainder from other categories (most recent first). Replaces a
 * full all-articles round-trip (500 rows, full content) that
 * fired on every article view.
 */
export const fetchRelatedArticles = async (
  excludeId: string,
  categoryId: string | null | undefined,
  limit: number = 3
): Promise<Article[]> => {
  if (limit <= 0) return [];
  try {
    const columns = CARD_WITH_TEXT_COLUMNS;
    let sameCategory: Article[] = [];
    if (categoryId) {
      const { data, error } = await supabase
        .from('articles')
        .select(columns)
        .eq('is_published', true)
        .eq('category_id', categoryId)
        .neq('id', excludeId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(limit);
      if (error) throw error;
      sameCategory = toCamelCaseArray<Article>((data || []) as unknown as Record<string, unknown>[]);
    }

    const remaining = limit - sameCategory.length;
    if (remaining <= 0) return sameCategory;

    // Fill the remainder. Exclude the article itself and (if we have one)
    // the category we already pulled from, so we don't risk dupes.
    let supplementalQuery = supabase
      .from('articles')
      .select(columns)
      .eq('is_published', true)
      .neq('id', excludeId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(remaining);
    if (categoryId) {
      // `neq` alone drops stories that sit on no shelf (NULL is never "not equal").
      supplementalQuery = supplementalQuery.or(`category_id.is.null,category_id.neq.${categoryId}`);
    }
    const { data: supplementalData, error: supplementalError } = await supplementalQuery;
    if (supplementalError) throw supplementalError;
    return [...sameCategory, ...toCamelCaseArray<Article>((supplementalData || []) as unknown as Record<string, unknown>[])];
  } catch (error) {
    if (!isAbortError(error)) {
      console.error('Error fetching related articles:', error);
    }
    return [];
  }
};

/**
 * Unified article creation. All three story types funnel through here:
 * one INSERT shape, one validation pass, UUID-based IDs, and consistent
 * cache invalidation. Replaces three near-identical inserts spread across
 * AdminDashboard / VideoStoryCreate / CarouselStoryCreate.
 */
export type NewArticleInput = {
  type: 'text' | 'video' | 'carousel';
  subtype?: ArticleSubtype | null;
  titleEn: string;
  titleRo: string;
  contentEn: string;
  contentRo: string;
  categoryId: string;
  userId: string;
  isPublished: boolean;
  location?: string;
  mediaUrl?: string | null;
  posterUrl?: string | null;
  mediaUrls?: string[];
  mediaCaptions?: MediaCaption[];
  /**
   * Atlas place and date. Omit to leave the columns untouched — which is
   * also what keeps saves working against a database that predates them.
   */
  placeDate?: ArticlePlaceDate;
  /**
   * "About this story". Omit to leave the columns untouched, for the same
   * reason as placeDate.
   */
  note?: { en: string | null; ro: string | null };
  /** A film's subtitles and chapters. Omit to leave the columns untouched. */
  film?: { subtitlesEnUrl: string | null; subtitlesRoUrl: string | null; chapters: FilmChapter[] | null };
  /** A text story's dated moments. Omit to leave the column untouched. */
  moments?: StoryMoment[] | null;
  /**
   * When a draft should publish itself (ISO), or null for no schedule. Omit
   * to leave the column untouched. Only an admin's value is kept: the
   * database pins it for everyone else (migration 20261110120000).
   */
  publishAt?: string | null;
};

export type ArticlePlaceDate = {
  lat: number | null;
  lng: number | null;
  placeNameEn: string | null;
  placeNameRo: string | null;
  yearStart: number | null;
  yearEnd: number | null;
  eraLabelEn: string | null;
  eraLabelRo: string | null;
  timeless: boolean;
};

/**
 * The same rules the articles table's CHECK constraints enforce
 * (migration 20261031120000), so a bad value fails here with a readable
 * message instead of as a constraint name from Postgres.
 */
export const PLACE_DATE_LIMITS = {
  PLACE_NAME_MAX: 120,
  ERA_LABEL_MAX: 80,
  YEAR_MIN: -3000,
  YEAR_MAX: 2100,
  // A box around Romania. The Atlas draws nothing else, and the box
  // catches swapped coordinates.
  LAT_MIN: 43.5,
  LAT_MAX: 48.5,
  LNG_MIN: 20,
  LNG_MAX: 30.5,
} as const;

export const validatePlaceDate = (p: ArticlePlaceDate): void => {
  const L = PLACE_DATE_LIMITS;
  if ((p.lat == null) !== (p.lng == null)) throw new Error('Set both latitude and longitude, or neither');
  if (p.lat != null && p.lng != null) {
    if (!Number.isFinite(p.lat) || p.lat < L.LAT_MIN || p.lat > L.LAT_MAX) throw new Error(`Latitude must be between ${L.LAT_MIN} and ${L.LAT_MAX}`);
    if (!Number.isFinite(p.lng) || p.lng < L.LNG_MIN || p.lng > L.LNG_MAX) throw new Error(`Longitude must be between ${L.LNG_MIN} and ${L.LNG_MAX}`);
  }
  if (p.placeNameEn) assertLen(p.placeNameEn, L.PLACE_NAME_MAX, 'Place name (English)');
  if (p.placeNameRo) assertLen(p.placeNameRo, L.PLACE_NAME_MAX, 'Place name (Romanian)');
  if (p.eraLabelEn) assertLen(p.eraLabelEn, L.ERA_LABEL_MAX, 'Period label (English)');
  if (p.eraLabelRo) assertLen(p.eraLabelRo, L.ERA_LABEL_MAX, 'Period label (Romanian)');
  const isYear = (y: number) => Number.isInteger(y) && y >= L.YEAR_MIN && y <= L.YEAR_MAX;
  if (p.yearStart != null && !isYear(p.yearStart)) throw new Error(`Start year must be a whole year between ${L.YEAR_MIN} and ${L.YEAR_MAX}`);
  if (p.yearEnd != null) {
    if (p.yearStart == null) throw new Error('An end year needs a start year');
    if (!isYear(p.yearEnd) || p.yearEnd < p.yearStart) throw new Error('End year must not be before the start year');
  }
  if (p.timeless && (p.yearStart != null || p.yearEnd != null)) throw new Error('A timeless story has no years');
};

const placeDateRow = (p: ArticlePlaceDate): Record<string, unknown> => {
  validatePlaceDate(p);
  const text = (v: string | null) => v?.trim() || null;
  return {
    lat: p.lat,
    lng: p.lng,
    place_name_en: text(p.placeNameEn),
    place_name_ro: text(p.placeNameRo),
    year_start: p.yearStart,
    year_end: p.yearEnd,
    era_label_en: text(p.eraLabelEn),
    era_label_ro: text(p.eraLabelRo),
    timeless: p.timeless,
  };
};

export const NOTE_MAX = 800;

const noteRow = (note: { en: string | null; ro: string | null }): Record<string, unknown> => {
  const en = note.en?.trim() || null;
  const ro = note.ro?.trim() || null;
  if (en) assertLen(en, NOTE_MAX, 'About this story (English)');
  if (ro) assertLen(ro, NOTE_MAX, 'About this story (Romanian)');
  return { note_en: en, note_ro: ro };
};

/**
 * The same limits as the CHECK constraints of migration 20261102140000, so
 * a bad value fails here with a readable message instead of a constraint
 * name from Postgres.
 */
export const FILM_LIMITS = { CHAPTERS_MAX: 30, CHAPTER_TITLE_MAX: 80, TIME_MAX: 86_400 } as const;
export const MOMENT_LIMITS = { MOMENTS_MAX: 10, WHEN_MAX: 24, LABEL_MAX: 60 } as const;

const filmRow = (film: NonNullable<NewArticleInput['film']>): Record<string, unknown> => {
  if (film.subtitlesEnUrl) assertLen(film.subtitlesEnUrl, ARTICLE_LIMITS.MEDIA_URL_MAX, 'Subtitles (English)');
  if (film.subtitlesRoUrl) assertLen(film.subtitlesRoUrl, ARTICLE_LIMITS.MEDIA_URL_MAX, 'Subtitles (Romanian)');
  const chapters = (film.chapters ?? [])
    .map((c) => ({ t: Math.round(c.t * 10) / 10, en: c.en?.trim() || undefined, ro: c.ro?.trim() || undefined }))
    .filter((c) => c.en || c.ro)
    .sort((a, b) => a.t - b.t);
  if (chapters.length > FILM_LIMITS.CHAPTERS_MAX) throw new Error(`At most ${FILM_LIMITS.CHAPTERS_MAX} film chapters`);
  chapters.forEach((c, i) => {
    if (!(c.t >= 0 && c.t <= FILM_LIMITS.TIME_MAX)) throw new Error(`Film chapter #${i + 1} has an impossible start time`);
    if (c.en) assertLen(c.en, FILM_LIMITS.CHAPTER_TITLE_MAX, `Film chapter #${i + 1} (English)`);
    if (c.ro) assertLen(c.ro, FILM_LIMITS.CHAPTER_TITLE_MAX, `Film chapter #${i + 1} (Romanian)`);
  });
  return {
    subtitles_en_url: film.subtitlesEnUrl || null,
    subtitles_ro_url: film.subtitlesRoUrl || null,
    film_chapters: chapters.length ? chapters : null,
  };
};

const momentsRow = (moments: StoryMoment[] | null): Record<string, unknown> => {
  const clean = (moments ?? [])
    .map((m) => ({
      chapter: m.chapter,
      when_en: m.when_en?.trim() || undefined,
      when_ro: m.when_ro?.trim() || undefined,
      label_en: m.label_en?.trim() || undefined,
      label_ro: m.label_ro?.trim() || undefined,
    }))
    .filter((m) => m.when_en || m.when_ro);
  if (clean.length > MOMENT_LIMITS.MOMENTS_MAX) throw new Error(`At most ${MOMENT_LIMITS.MOMENTS_MAX} moments`);
  clean.forEach((m) => {
    const n = `Moment of chapter ${m.chapter + 1}`;
    if (!Number.isInteger(m.chapter) || m.chapter < 0 || m.chapter > 49) throw new Error(`${n}: unknown chapter`);
    if (m.when_en) assertLen(m.when_en, MOMENT_LIMITS.WHEN_MAX, `${n}, when (English)`);
    if (m.when_ro) assertLen(m.when_ro, MOMENT_LIMITS.WHEN_MAX, `${n}, when (Romanian)`);
    if (m.label_en) assertLen(m.label_en, MOMENT_LIMITS.LABEL_MAX, `${n}, label (English)`);
    if (m.label_ro) assertLen(m.label_ro, MOMENT_LIMITS.LABEL_MAX, `${n}, label (Romanian)`);
  });
  return { moments: clean.length ? clean : null };
};

// Article field caps. The DB has no length constraints, so a malicious or
// buggy client could otherwise insert arbitrarily large content and abuse
// row size / bandwidth. Enforced here so every create-path agrees.
export const ARTICLE_LIMITS = {
  TITLE_MAX: 200,
  // 50k chars per language ≈ ~10k words, generous for any long-form story.
  CONTENT_MAX: 50_000,
  LOCATION_MAX: 100,
  MEDIA_URL_MAX: 2_000,
  MEDIA_URLS_MAX: 30,
  MEDIA_CAPTION_MAX: 500,
} as const;

const assertLen = (value: string, max: number, field: string) => {
  if (value.length > max) {
    throw new Error(say(`${field} is longer than ${max} characters.`, `${field} depășește ${max} de caractere.`));
  }
};

/**
 * The checks every save runs, new story or edit, so the two can't drift
 * apart: what's required, the length caps, and that every media file is one
 * of the archive's own (see isArchiveMediaUrl).
 */
const validateArticleInput = (input: Omit<NewArticleInput, 'userId'>): void => {
  const titleEn = input.titleEn.trim();
  const titleRo = input.titleRo.trim();
  const location = input.location?.trim() || null;

  if (!titleEn) throw new Error(say('The English title is required.', 'Titlul în engleză este obligatoriu.'));
  if (!titleRo) throw new Error(say('The Romanian title is required.', 'Titlul în română este obligatoriu.'));
  if (!input.categoryId) throw new Error(say('Choose a shelf for the story.', 'Alege un raft pentru poveste.'));

  assertLen(titleEn, ARTICLE_LIMITS.TITLE_MAX, 'Title (English)');
  assertLen(titleRo, ARTICLE_LIMITS.TITLE_MAX, 'Title (Romanian)');
  assertLen(input.contentEn, ARTICLE_LIMITS.CONTENT_MAX, 'Content (English)');
  assertLen(input.contentRo, ARTICLE_LIMITS.CONTENT_MAX, 'Content (Romanian)');
  if (location) assertLen(location, ARTICLE_LIMITS.LOCATION_MAX, 'Location');
  if (input.mediaUrl) assertLen(input.mediaUrl, ARTICLE_LIMITS.MEDIA_URL_MAX, 'Media URL');
  if (input.posterUrl) assertLen(input.posterUrl, ARTICLE_LIMITS.MEDIA_URL_MAX, 'Poster URL');

  if (input.mediaUrls) {
    if (input.mediaUrls.length > ARTICLE_LIMITS.MEDIA_URLS_MAX) {
      throw new Error(`Too many gallery images (max ${ARTICLE_LIMITS.MEDIA_URLS_MAX})`);
    }
    input.mediaUrls.forEach((url, i) => assertLen(url, ARTICLE_LIMITS.MEDIA_URL_MAX, `Gallery image #${i + 1}`));
  }
  if (input.mediaCaptions) {
    input.mediaCaptions.forEach((cap, i) => {
      if (cap?.en) assertLen(cap.en, ARTICLE_LIMITS.MEDIA_CAPTION_MAX, `Caption #${i + 1} (English)`);
      if (cap?.ro) assertLen(cap.ro, ARTICLE_LIMITS.MEDIA_CAPTION_MAX, `Caption #${i + 1} (Romanian)`);
    });
  }

  const media: [string | null | undefined, string][] = [
    [input.mediaUrl, 'The cover or film'],
    [input.posterUrl, 'The poster'],
    ...(input.mediaUrls ?? []).map((url, i): [string, string] => [url, `Gallery image #${i + 1}`]),
    [input.film?.subtitlesEnUrl, 'Subtitles (English)'],
    [input.film?.subtitlesRoUrl, 'Subtitles (Romanian)'],
  ];
  for (const [url, field] of media) {
    if (!isArchiveMediaUrl(url)) {
      throw new Error(`${field}: ${foreignMediaMessage(uiLang())}`);
    }
  }
};

export const newArticleId = (): string => `art_${crypto.randomUUID()}`;

/**
 * Saves a new story. The editor keeps one id for as long as it is open: when
 * the answer to a first try was lost on the way, the story is already there,
 * and the second try updates it instead of making a twin.
 */
export const createArticle = async (input: NewArticleInput, id: string): Promise<void> => {
  if (!input.userId) throw new Error(say('Please sign in again.', 'Autentifică-te din nou.'));
  validateArticleInput(input);

  const { error } = await supabase.from('articles').insert(articleRow(input, id));
  // 23505: a row with this id exists already.
  if (error?.code === '23505') return updateArticle({ ...input, id });
  if (error) throw error;

  invalidatePublicContentCache();
};

/** The row a new story is saved as (createArticle), and what the editors' Preview shows. */
const articleRow = (input: NewArticleInput, id: string): Record<string, unknown> => ({
  id,
  title_en: input.titleEn.trim(),
  title_ro: input.titleRo.trim(),
  content_en: input.contentEn,
  content_ro: input.contentRo,
  category_id: input.categoryId,
  location: input.location?.trim() || null,
  media_url: input.mediaUrl ?? null,
  poster_url: input.posterUrl ?? null,
  media_urls: input.mediaUrls ?? null,
  media_captions: input.mediaCaptions ?? null,
  user_id: input.userId,
  is_published: input.isPublished,
  type: input.type,
  subtype: input.type === 'text' ? (input.subtype ?? null) : null,
  // created_at is deliberately NOT sent. The column defaults to now(), and
  // updated_at is set by the same default in the same transaction — so
  // letting the server stamp both keeps them on one clock. Sending a
  // client timestamp made created_at lead updated_at by the round-trip
  // latency (~230ms on the row that exposed this), which the article page
  // publishes as an article:modified_time *earlier* than its
  // article:published_time. It also made the archive's sort key
  // client-controlled for no benefit.
  ...(input.placeDate ? placeDateRow(input.placeDate) : {}),
  ...(input.note ? noteRow(input.note) : {}),
  ...(input.film ? filmRow(input.film) : {}),
  ...(input.moments !== undefined ? momentsRow(input.moments) : {}),
  // A published story has no schedule left to keep.
  ...(input.publishAt !== undefined ? { publish_at: input.isPublished ? null : input.publishAt } : {}),
});

/**
 * The story as it would read once saved, for the editors' Preview: the row
 * createArticle builds from the same input, as an Article. Nothing is
 * checked and nothing is sent. `createdAt` is the date readers would see.
 */
export const previewArticle = (input: NewArticleInput, at: { id: string; createdAt: string }): Article =>
  toCamelCase<Article>({ ...articleRow(input, at.id), created_at: at.createdAt, updated_at: at.createdAt });

export type UpdateArticleInput = Omit<NewArticleInput, 'userId'> & { id: string };

/** The story was saved elsewhere after the editor read it. */
export class StoryChangedError extends Error {
  constructor() {
    super(say('This story was changed after you opened it.', 'Povestea a fost modificată după ce ai deschis-o.'));
    this.name = 'StoryChangedError';
  }
}

/**
 * Saves a story. With `ifUnchangedSince` (the updated_at the editor read),
 * only when nobody saved it in the meantime: see lib/save-story.
 */
export const updateArticle = async (input: UpdateArticleInput, ifUnchangedSince?: string | null): Promise<void> => {
  if (!input.id) throw new Error('Article id is required');
  validateArticleInput(input);

  const updates: Record<string, unknown> = {
    title_en: input.titleEn.trim(),
    title_ro: input.titleRo.trim(),
    content_en: input.contentEn,
    content_ro: input.contentRo,
    category_id: input.categoryId,
    location: input.location?.trim() || null,
    media_url: input.mediaUrl ?? null,
    poster_url: input.posterUrl ?? null,
    media_urls: input.mediaUrls ?? null,
    media_captions: input.mediaCaptions ?? null,
    subtype: input.type === 'text' ? (input.subtype ?? null) : null,
    is_published: input.isPublished,
    ...(input.placeDate ? placeDateRow(input.placeDate) : {}),
    ...(input.note ? noteRow(input.note) : {}),
    ...(input.film ? filmRow(input.film) : {}),
    ...(input.moments !== undefined ? momentsRow(input.moments) : {}),
    // A published story has no schedule left to keep.
    ...(input.publishAt !== undefined ? { publish_at: input.isPublished ? null : input.publishAt } : {}),
  };

  let query = supabase.from('articles').update(updates).eq('id', input.id);
  if (ifUnchangedSince) query = query.eq('updated_at', ifUnchangedSince);
  const { data, error } = await query.select('id');
  if (error) throw error;
  if (ifUnchangedSince && !data?.length) {
    // Nothing matched: changed since, or gone, or no longer this author's.
    const { data: now } = await supabase.from('articles').select('updated_at').eq('id', input.id).maybeSingle();
    if (now && now.updated_at !== ifUnchangedSince) throw new StoryChangedError();
  }
  requireRows(data, 'story');

  invalidatePublicContentCache();
};

/**
 * Every shelf, in the order the desk sets, then by name for any ties. The
 * footer and the page ask at the same moment on every visit, so the request
 * itself is shared, not only its answer.
 */
export const fetchCategories = (): Promise<Category[]> => {
  if (_categoriesCache && Date.now() - _categoriesCache.time < CACHE_TTL) return _categoriesCache.request;
  const request = (async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('name_en', { ascending: true });
    if (error) throw error;
    return toCamelCaseArray<Category>(data || []);
  })();
  const entry = { time: Date.now(), request };
  _categoriesCache = entry;
  // A failure is not worth remembering: the next page asks again.
  request.catch(() => { if (_categoriesCache === entry) _categoriesCache = null; });
  return request;
};

/**
 * Shortest query `searchArticles` will run.
 *
 * One or two letters match nearly every story, and every search reads the
 * full text of the archive. The search box fires on a 300ms debounce, so
 * without a floor a single keystroke was enough to start one. Exported so
 * the UI can explain the threshold instead of showing an inaccurate "no
 * results". search_articles() enforces the same floor server-side.
 */
export const SEARCH_MIN_LENGTH = 3;

/**
 * Accent-insensitive search over published articles.
 *
 * Runs through the `search_articles` RPC (migration
 * 20260813165613_unaccent_search.sql) rather
 * than a PostgREST filter chain, because the match has to fold diacritics on
 * both sides — on a Romanian archive, "Marasesti" must find "Mărășești" —
 * and PostgREST can't call unaccent() inside a filter.
 *
 * Moving into the database also removes a whole class of escaping problems:
 * the term is a bound parameter, so PostgREST's own syntax (commas splitting
 * clauses, parentheses grouping) never sees it, and the function escapes the
 * LIKE metacharacters itself. The RPC returns the card column set, so the
 * content columns it searches are never sent back over the wire.
 */
export const searchArticles = async (query: string, limit = 6): Promise<Article[]> => {
  const q = query.trim();
  if (q.length < SEARCH_MIN_LENGTH) return [];
  const { data, error } = await supabase.rpc('search_articles', {
    p_query: q,
    p_limit: limit,
  });
  if (error) throw error;
  const rows = (data || []) as Record<string, unknown>[];
  const results = toCamelCaseArray<Article>(rows);
  // search_articles returns place and date itself since migration
  // 20261117120000; before that, a second request adds them.
  return rows.length && !('lat' in rows[0]) ? withPlaceAndDate(results) : results;
};

/**
 * Adds each story's place and date (the Atlas columns) to rows that were
 * selected without them: search_articles' results before migration
 * 20261117120000, which lead with "place · when" like every other story
 * card. One small query for at most a handful of ids; on any failure the
 * rows come back as they were, county and all.
 */
const withPlaceAndDate = async (rows: Article[]): Promise<Article[]> => {
  if (!rows.length) return rows;
  try {
    const cards = await fetchArticleCardsByIds(rows.map((r) => r.id));
    const byId = new Map(cards.map((c) => [c.id, c]));
    return rows.map((r) => {
      const c = byId.get(r.id);
      return c
        ? {
            ...r,
            lat: c.lat, lng: c.lng, placeNameEn: c.placeNameEn, placeNameRo: c.placeNameRo,
            yearStart: c.yearStart, yearEnd: c.yearEnd, eraLabelEn: c.eraLabelEn, eraLabelRo: c.eraLabelRo,
            timeless: c.timeless,
          }
        : r;
    });
  } catch {
    return rows;
  }
};

/**
 * PAGINATION_TIEBREAKER
 *
 * Every paged query in this file sorts by `created_at` and then by `id`.
 * `created_at` is not unique — a bulk import or two quick saves can share a
 * timestamp — and Postgres makes no promise about the relative order of tied
 * rows between queries. Without the tiebreaker, a row can appear on two
 * consecutive pages or on neither, which surfaces as a duplicate card or a
 * story that is simply missing from the grid. `id` is the primary key, so it
 * makes the total order deterministic at no meaningful cost.
 */
export const fetchArticlesPage = async (
  page: number,
  pageSize: number,
  categoryId?: string | null,
  /** Rows to pass over before page 1 starts (Home shows the newest five above its grid). */
  skip = 0
): Promise<{ articles: Article[]; total: number }> => {
  const start = skip + (page - 1) * pageSize;
  const end = start + pageSize - 1;

  let query = supabase
    .from('articles')
    .select('*', { count: 'exact' })
    .eq('is_published', true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });

  if (categoryId) {
    query = query.eq('category_id', categoryId);
  }

  const { data, error, count } = await query.range(start, end);
  if (error) throw error;
  return { articles: toCamelCaseArray<Article>(data || []), total: count ?? 0 };
};

/**
 * Picks a random published article.
 *
 * Only the id is selected — the sole caller navigates to /article/:id, which
 * fetches the row itself. The previous version pulled every column of the
 * chosen row, including both full content columns, and discarded all of it.
 */
export const fetchRandomArticle = async (): Promise<{ id: string } | null> => {
  try {
    const { count } = await supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('is_published', true);
    if (!count) return null;
    const offset = Math.floor(Math.random() * count);
    const { data, error } = await supabase
      .from('articles')
      .select('id')
      .eq('is_published', true)
      // Ordered so the offset maps to a well-defined row. Without it the
      // pick is uniform only over whatever order the planner happened to
      // produce, and an unordered OFFSET is not guaranteed to return a row
      // at all. See PAGINATION_TIEBREAKER.
      .order('id', { ascending: true })
      .range(offset, offset)
      .maybeSingle();
    if (error || !data?.id) return null;
    return { id: data.id };
  } catch {
    return null;
  }
};

/**
 * Fetches any article by ID regardless of published status — for use by
 * admin/writer edit flows that need to load drafts.
 */
export const fetchAnyArticle = async (id: string): Promise<Article | null> => {
  try {
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toCamelCase<Article>(data);
  } catch (error) {
    if (!isAbortError(error)) {
      console.error("Error fetching article:", error);
      throw error;
    }
    return null;
  }
};

/** How many times each of these stories has been read (a shelf's "Most read" order). Missing rows count as 0. */
export const fetchViewCounts = async (ids: string[]): Promise<Record<string, number>> => {
  if (!ids.length) return {};
  const { data, error } = await supabase.from('article_views').select('article_id, view_count').in('article_id', ids);
  if (error) throw error;
  const out: Record<string, number> = {};
  for (const row of (data || []) as { article_id: string; view_count: number | null }[]) out[row.article_id] = row.view_count || 0;
  return out;
};

export const fetchPublicArticle = async (id: string): Promise<{ article: Article | null, views: number }> => {
  try {
    const articlePromise = supabase.from('articles').select('*').eq('id', id).eq('is_published', true).maybeSingle();
    const viewsPromise = supabase.from('article_views').select('view_count').eq('article_id', id).maybeSingle();

    const [artResult, viewsResult] = await Promise.allSettled([articlePromise, viewsPromise]);

    const articleRes = artResult.status === 'fulfilled' ? artResult.value : { data: null, error: new Error('Article query failed') };
    const viewsRes = viewsResult.status === 'fulfilled' ? viewsResult.value : { data: null, error: new Error('Views query failed') };

    if (articleRes.error) throw articleRes.error;
    if (!articleRes.data) return { article: null, views: 0 };
    if (viewsRes.error) console.warn('Failed to fetch view count:', viewsRes.error);

    return {
      article: toCamelCase<Article>(articleRes.data),
      views: viewsRes.data?.view_count || 0
    };
  } catch (error) {
    if (!isAbortError(error)) {
      console.error("Error fetching article from Supabase:", error);
      throw error;
    }
    return { article: null, views: 0 };
  }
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
const prefetchedArticles = new Map<string, { at: number; request: ReturnType<typeof fetchPublicArticle> }>();
const PREFETCH_TTL_MS = 30_000;

export const prefetchPublicArticle = (id: string): void => {
  if (prefetchedArticles.has(id)) return;
  const request = fetchPublicArticle(id);
  // The page handles a failure when it takes the request over. This only
  // keeps a failure from being reported as unhandled if the reader leaves first.
  request.catch(() => {});
  prefetchedArticles.set(id, { at: Date.now(), request });
  // The journey it may be a stop on, alongside: the strip naming it sits
  // above the title, so arriving late would push the story down.
  fetchJourneyStop(id).catch(() => {});
};

export const takePrefetchedArticle = (id: string): ReturnType<typeof fetchPublicArticle> | undefined => {
  const entry = prefetchedArticles.get(id);
  prefetchedArticles.delete(id);
  return entry && Date.now() - entry.at < PREFETCH_TTL_MS ? entry.request : undefined;
};

const COMMENTS_PAGE_SIZE = 25;

/** A reader's own note, with the story it was left on (null if that story is no longer published). */
export type ReaderNote = { id: string; content: string; createdAt: string; article: Article | null };

/** The notes a reader has left, newest first (their profile's "Your notes"). */
export const fetchReaderNotes = async (userId: string): Promise<ReaderNote[]> => {
  const { data, error } = await supabase
    .from('comments')
    .select('id, content, created_at, article_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = (data || []) as { id: string; content: string; created_at: string; article_id: string }[];
  const cards = rows.length ? await fetchArticleCardsByIds([...new Set(rows.map((r) => r.article_id))]) : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  return rows.map((r) => ({ id: r.id, content: r.content, createdAt: r.created_at, article: byId.get(r.article_id) ?? null }));
};

/**
 * Fetches comments for an article in pages of `COMMENTS_PAGE_SIZE`.
 * Returns the page of comments plus the total count so the UI can
 * decide whether to show "Load more".
 */
export const fetchComments = async (
  articleId: string,
  page: number = 0
): Promise<{ comments: Comment[]; total: number }> => {
  try {
    const start = page * COMMENTS_PAGE_SIZE;
    const end = start + COMMENTS_PAGE_SIZE - 1;
    const { data, error, count } = await supabase
      .from('comments')
      .select('*', { count: 'exact' })
      .eq('article_id', articleId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(start, end);

    if (error) throw error;
    return {
      comments: toCamelCaseArray<Comment>(data || []),
      total: count ?? 0,
    };
  } catch (error) {
    if (!isAbortError(error)) {
      console.error("Error fetching comments from Supabase:", error);
      throw error;
    }
    return { comments: [], total: 0 };
  }
};

/**
 * Re-fetches the first `pageCount` pages of comments as a single query.
 *
 * Used when refreshing after a post/edit/delete: the reader may have paged
 * through several batches, and issuing one request per loaded page turned a
 * single reply into N round-trips. One widened range covers the same rows.
 */
export const fetchCommentsThroughPage = async (
  articleId: string,
  pageCount: number
): Promise<{ comments: Comment[]; total: number }> => {
  const pages = Math.max(1, Math.floor(pageCount));
  try {
    const { data, error, count } = await supabase
      .from('comments')
      .select('*', { count: 'exact' })
      .eq('article_id', articleId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(0, pages * COMMENTS_PAGE_SIZE - 1);

    if (error) throw error;
    return {
      comments: toCamelCaseArray<Comment>(data || []),
      total: count ?? 0,
    };
  } catch (error) {
    if (!isAbortError(error)) {
      console.error("Error refreshing comments from Supabase:", error);
      throw error;
    }
    return { comments: [], total: 0 };
  }
};

/**
 * Posts a reader's note: "ok", "refused" (the insert policy said no), or
 * "failed". Nearly always a refusal means more than five notes in a minute
 * (private.comment_count_last_minute); a suspended account, or a story just
 * taken down, answers the same way.
 */
export const postComment = async (
  comment: Pick<Comment, 'articleId' | 'userId' | 'content'>
): Promise<'ok' | 'refused' | 'failed'> => {
  // user_display_name is set server-side by the set_comment_display_name
  // BEFORE INSERT trigger (migrations 20260507/20260508). Sending one from
  // the client used to look meaningful but was always discarded — strip it
  // from the type so callers don't bother building the value.
  try {
    const { error } = await supabase.from('comments').insert(toSnakeCase({
      id: `cmt_${crypto.randomUUID()}`,
      ...comment
    }));
    if (!error) return 'ok';
    if (error.code === '42501') return 'refused';
    console.error("Error posting comment to Supabase:", error);
    return 'failed';
  } catch (error) {
    console.error("Error posting comment to Supabase:", error);
    return 'failed';
  }
};

export const deleteComment = async (commentId: string, userId: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase
      .from('comments')
      .delete()
      .eq('id', commentId)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  } catch (error) {
    console.error("Error deleting comment:", error);
    return false;
  }
};

export const updateComment = async (commentId: string, userId: string, content: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase
      .from('comments')
      .update({ content })
      .eq('id', commentId)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  } catch (error) {
    console.error("Error updating comment:", error);
    return false;
  }
};

export const incrementView = async (articleId: string): Promise<boolean> => {
  // Deduplicate: one view per article per session
  try {
    const key = `rostory_viewed_${articleId}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch {
    // sessionStorage unavailable — proceed anyway
  }

  // Routes through the `increment-view` Edge Function so we get a per-IP
  // rate limit. Calling the RPC directly is no longer permitted — anon
  // and authenticated roles had EXECUTE revoked in migration
  // 20260428000000_lock_increment_article_view.sql.
  try {
    const { error } = await supabase.functions.invoke('increment-view', {
      body: { articleId }
    });
    if (error) throw error;
    return true;
  } catch (error) {
    console.warn("Error incrementing view:", error);
    return false;
  }
};

export const toggleFavorite = async (articleId: string): Promise<boolean> => {
  // Single atomic RPC (public.toggle_favorite). Returns true if the favorite
  // was added, false if it was removed. The function derives the user from
  // auth.uid() server-side, runs under the caller's RLS, and does the
  // delete/insert in one transaction — so there's no TOCTOU race and, unlike
  // the previous INSERT-first approach, no 409 Conflict logged in the console
  // on every un-favorite.
  const { data, error } = await supabase.rpc('toggle_favorite', { p_article_id: articleId });
  if (error) {
    console.error("Error toggling favorite in Supabase:", error);
    throw error;
  }
  return data === true;
};

export const fetchUserFavorites = async (userId: string): Promise<Article[]> => {
  try {
    // Single round-trip: embed the article through the favorites FK.
    // `!inner` + the is_published filter hides favorites whose article was
    // unpublished after the favorite was created — clicking such an entry
    // would 404 via fetchPublicArticle. (Previously two sequential queries.)
    const { data, error } = await supabase
      .from('favorites')
      .select('created_at, articles!inner(*)')
      .eq('user_id', userId)
      .eq('articles.is_published', true)
      // Last saved first, as a shelf is filled.
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });

    if (error) throw error;
    const rows = (data ?? []) as unknown as { articles: Record<string, unknown> }[];
    return toCamelCaseArray<Article>(rows.map((r) => r.articles));
  } catch (error) {
    if (!isAbortError(error)) {
      console.error("Error fetching user favorites from Supabase:", error);
      throw error;
    }
    return [];
  }
};

/**
 * Admin Actions
 *
 * Edge Function calls can occasionally send a stale/expired access token during
 * session restore/refresh races. We pass an explicit Authorization header and,
 * on a 401 response, refresh the session once and retry.
 */
const getAuthHeaders = async (opts?: { refresh?: boolean }): Promise<Record<string, string>> => {
  if (opts?.refresh) {
    const { error } = await supabase.auth.refreshSession();
    if (error) {
      throw error;
    }
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Not authenticated');
  }
  return { Authorization: `Bearer ${session.access_token}` };
};

// Supabase function-error shape is internal (not exported by the SDK).
// We probe the small subset we care about — `context` or `response` carrying
// a fetch Response — without binding to a specific type.
type SupabaseFunctionErrorLike = {
  context?: { status?: number; clone?: () => { text: () => Promise<string> } };
  response?: { status?: number; clone?: () => { text: () => Promise<string> } };
};

const getFunctionErrorDebug = async (error: unknown): Promise<{ status?: number; body?: string }> => {
  const e = error as SupabaseFunctionErrorLike | null;
  const response = e?.context ?? e?.response;
  if (!response || typeof response.status !== 'number') {
    return {};
  }

  let body: string | undefined;
  if (typeof response.clone === 'function') {
    try {
      body = await response.clone().text();
    } catch {
      body = undefined;
    }
  }

  return { status: response.status, body };
};

const isFunction401 = (error: unknown): boolean => {
  const e = error as SupabaseFunctionErrorLike | null;
  const response = e?.context ?? e?.response;
  return response?.status === 401;
};

/**
 * Calls an admin edge function with the reader's session, refreshing the
 * session once on a 401. Exported for the desk's newsletter function.
 */
export const invokeAdminFunction = async <T = unknown>(fn: string, body: Record<string, unknown>): Promise<T> => {
  let headers = await getAuthHeaders();
  let result = await supabase.functions.invoke(fn, { body, headers });

  if (result.error && isFunction401(result.error)) {
    const firstError = await getFunctionErrorDebug(result.error);
    console.warn(`${fn} returned 401, attempting session refresh and retry`, firstError);

    headers = await getAuthHeaders({ refresh: true });
    result = await supabase.functions.invoke(fn, { body, headers });
  }

  if (result.error) {
    const debug = await getFunctionErrorDebug(result.error);
    console.error(`${fn} call failed:`, { body, ...debug, error: result.error });
    throw result.error;
  }

  return result.data as T;
};

const invokeAdminApi = <T = unknown>(body: Record<string, unknown>): Promise<T> => invokeAdminFunction<T>('admin-api', body);

export const fetchAllUsers = async (page: number = 1, perPage: number = 25): Promise<AdminUsersPage> => {
  try {
    const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
    const safePerPage = Number.isFinite(perPage) ? Math.min(100, Math.max(1, Math.floor(perPage))) : 25;
    const data = await invokeAdminApi<Partial<AdminUsersPage>>({
      action: 'getUsers',
      page: safePage,
      perPage: safePerPage,
    });

    // Default emailVerified to `true` when the server omits it. During a
    // deployment window where the edge function still returns the old
    // shape, treating unknown as verified avoids alarming admins with a
    // false "Unverified" badge on every row.
    const rawUsers = Array.isArray(data.users) ? (data.users as Partial<AdminUserSummary>[]) : [];
    const users: AdminUserSummary[] = rawUsers.map((u) => ({
      id: u.id ?? '',
      email: u.email ?? '',
      displayName: u.displayName ?? '',
      avatarUrl: u.avatarUrl ?? '',
      role: (u.role ?? 'reader') as AdminUserSummary['role'],
      createdAt: u.createdAt ?? '',
      emailVerified: u.emailVerified ?? true,
      suspended: u.suspended ?? false,
    }));

    return {
      users,
      page: typeof data.page === 'number' ? data.page : safePage,
      perPage: typeof data.perPage === 'number' ? data.perPage : safePerPage,
      total: typeof data.total === 'number' ? data.total : null,
      hasMore: typeof data.hasMore === 'boolean'
        ? data.hasMore
        : users.length === safePerPage,
    };
  } catch (error) {
    console.error("Error fetching users from Supabase:", error);
    throw error;
  }
};

export const deleteUser = async (id: string) => {
  try {
    const data = await invokeAdminApi<{ success?: boolean }>({ action: 'deleteUser', id });
    return !!data?.success;
  } catch (error) {
    console.error("Error deleting user via Supabase:", error);
    return false;
  }
};

/**
 * Storage housekeeping (admin only).
 *
 * Files in the `articles` bucket that no article references — a media
 * upload whose article was never saved, or whose article has since been
 * deleted or re-uploaded. The editors handle the cases they can see, but
 * a tab closed mid-edit skips their cleanup, so the bucket still drifts.
 *
 * Both calls go through admin-api, which runs the detection query with a
 * grace period (`minAgeHours`, default 24) so an in-progress draft's
 * upload is never a candidate.
 */
type OrphanedMediaFile = {
  name: string;
  bytes: number;
  lastModified: string;
};

/** Buckets the orphan sweeper knows how to scan. Mirrors BUCKET_RPCS in admin-api. */
export type StorageBucket = 'articles' | 'avatars';

export const SWEEPABLE_BUCKETS: readonly StorageBucket[] = ['articles', 'avatars'] as const;

export type OrphanedMediaReport = {
  bucket: StorageBucket;
  minAgeHours: number;
  count: number;
  totalBytes: number;
  files: OrphanedMediaFile[];
};

type OrphanedMediaPurgeResult = {
  bucket: StorageBucket;
  minAgeHours: number;
  candidates: number;
  removed: number;
  failed: number;
  freedBytes: number;
  totalBytes: number;
};

export const fetchOrphanedMedia = async (
  bucket: StorageBucket = 'articles',
  minAgeHours = 24
): Promise<OrphanedMediaReport> => {
  const data = await invokeAdminApi<Partial<OrphanedMediaReport>>({
    action: 'listOrphanedMedia',
    bucket,
    minAgeHours,
  });
  return {
    bucket: data?.bucket ?? bucket,
    minAgeHours: data?.minAgeHours ?? minAgeHours,
    count: data?.count ?? 0,
    totalBytes: data?.totalBytes ?? 0,
    files: data?.files ?? [],
  };
};

export const purgeOrphanedMedia = async (
  bucket: StorageBucket = 'articles',
  minAgeHours = 24
): Promise<OrphanedMediaPurgeResult> => {
  const data = await invokeAdminApi<Partial<OrphanedMediaPurgeResult>>({
    action: 'purgeOrphanedMedia',
    bucket,
    minAgeHours,
  });
  return {
    bucket: data?.bucket ?? bucket,
    minAgeHours: data?.minAgeHours ?? minAgeHours,
    candidates: data?.candidates ?? 0,
    removed: data?.removed ?? 0,
    failed: data?.failed ?? 0,
    freedBytes: data?.freedBytes ?? 0,
    totalBytes: data?.totalBytes ?? 0,
  };
};

export const deleteOwnAccount = async (): Promise<boolean> => {
  try {
    const data = await invokeAdminApi<{ success?: boolean }>({ action: 'deleteOwnAccount' });
    return !!data?.success;
  } catch (error) {
    console.error("Error deleting own account:", error);
    return false;
  }
};

type UserDataExport = {
  exportedAt: string;
  account: {
    id: string;
    email?: string;
    createdAt?: string;
    emailConfirmedAt?: string | null;
    lastSignInAt?: string | null;
    role?: string;
  };
  profile: Record<string, unknown> | null;
  articles: Record<string, unknown>[];
  comments: Record<string, unknown>[];
  favorites: Record<string, unknown>[];
  newsletter: Record<string, unknown> | null;
};

export const exportOwnData = async (): Promise<UserDataExport | null> => {
  try {
    return await invokeAdminApi<UserDataExport>({ action: 'exportOwnData' });
  } catch (error) {
    console.error("Error exporting user data:", error);
    return null;
  }
};

/** Suspend a reader (no sign-in until restored) or restore them. Nothing they wrote is removed. */
export const setUserSuspended = async (userId: string, suspended: boolean): Promise<boolean> => {
  try {
    const data = await invokeAdminApi<{ success?: boolean }>({ action: 'setUserSuspended', userId, suspended });
    return !!data?.success;
  } catch (error) {
    console.error("Error suspending user:", error);
    return false;
  }
};

export const updateUserRole = async (userId: string, role: string) => {
  try {
    const data = await invokeAdminApi<{ success?: boolean }>({ action: 'updateUserRole', userId, role });
    return !!data?.success;
  } catch (error) {
    console.error("Error updating user role via Supabase:", error);
    return false;
  }
};

type ContactMessageResult = {
  ok: boolean;
  status?: number;
  error?: string;
};

export const sendContactMessage = async (
  name: string,
  email: string,
  message: string,
  website: string = "",
  subject?: string
): Promise<ContactMessageResult> => {
  try {
    const { data, error } = await supabase.functions.invoke('contact-email', {
      body: { name, email, message, website, subject }
    });

    if (error) {
      const debug = await getFunctionErrorDebug(error);
      let messageText: string | undefined;
      if (debug.body) {
        try {
          const parsed = JSON.parse(debug.body);
          if (typeof parsed?.error === 'string') {
            messageText = parsed.error;
          }
        } catch {
          messageText = debug.body;
        }
      }
      return { ok: false, status: debug.status, error: messageText };
    }

    if (data?.ok === true) {
      return { ok: true };
    }

    return { ok: false, error: 'Unexpected response from contact function' };
  } catch (error) {
    console.error("Error sending message via Supabase:", error);
    return { ok: false, error: "Request failed" };
  }
};

// ---- Storage ----

/**
 * Best-effort cleanup of a storage object. Used after a user removes media
 * from a draft / replaces an avatar / cancels an upload — without this, the
 * file lingers in the bucket forever.
 *
 * Errors are intentionally swallowed: if the file is already gone or the
 * caller lacks permission, we still want the UI to proceed cleanly.
 */
export const deleteStorageFile = async (bucket: string, path: string): Promise<void> => {
  if (!path) return;
  try {
    // `remove` reports a refusal in its result rather than by throwing.
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) console.warn(`Failed to delete storage file ${bucket}/${path}:`, error.message);
  } catch (error) {
    console.warn(`Failed to delete storage file ${bucket}/${path}:`, error);
  }
};

/**
 * Deletes a story file only if no other story still points at it. The
 * editors invite pasting the link of an uploaded picture, so two stories can
 * share one file; replacing it in one must not take it from the other. Where
 * the check itself fails the file is kept: an orphan is cheaper than a hole.
 * (A writer sees only published stories and their own, so a draft of someone
 * else's is invisible here; the storage sweep remains the backstop.)
 */
export const deleteStorageFileIfUnused = async (bucket: string, path: string, exceptArticleId?: string | null): Promise<void> => {
  if (!path) return;
  try {
    const url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    let query = supabase
      .from('articles')
      .select('id', { head: false })
      .or(`media_url.eq."${url}",poster_url.eq."${url}",subtitles_en_url.eq."${url}",subtitles_ro_url.eq."${url}",media_urls.cs.{"${url}"}`)
      .limit(1);
    if (exceptArticleId) query = query.neq('id', exceptArticleId);
    const { data, error } = await query;
    if (error || (data?.length ?? 0) > 0) return;
  } catch {
    return;
  }
  await deleteStorageFile(bucket, path);
};

/**
 * Extracts the in-bucket path from a Supabase public URL of the form
 * `https://<project>.supabase.co/storage/v1/object/public/<bucket>/<path>`.
 * Returns null for unrecognized URL shapes.
 */
export const extractStoragePath = (publicUrl: string, bucket: string): string | null => {
  if (!publicUrl) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  const tail = publicUrl.slice(idx + marker.length);
  // Strip query / fragment that Supabase sometimes appends for cache-busting.
  const clean = tail.split('?')[0].split('#')[0];
  return clean || null;
};

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'] as const;
const IMAGE_MIME_PREFIXES = ['image/'] as const;
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v'] as const;
const VIDEO_MIME_PREFIXES = ['video/'] as const;

/**
 * Best-effort magic-byte check that the file's *content* matches the kind we
 * expect, not just its (user-controlled) extension and MIME type. Catches
 * honest mistakes like a renamed .exe or a video renamed to .jpg before we
 * spend bandwidth uploading it. Not a security boundary — the client is
 * untrusted; RLS scopes the path and the buckets only ever serve bytes back.
 *
 * Deliberately permissive: unknown-but-plausible container layouts pass
 * rather than blocking a legitimate upload.
 */
const matchesMagicBytes = async (file: File, kind: UploadKind): Promise<boolean> => {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch {
    // Couldn't read the header (transient) — don't block the upload on it.
    return true;
  }
  if (bytes.length < 12) return false;

  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.slice(start, end));
  const boxType = ascii(4, 8);   // ISO-BMFF box type (mp4/mov/m4v/avif)
  const brand = ascii(8, 12);    // ftyp major brand

  const isIsoBmff = ['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].includes(boxType);
  // avif/avis are the canonical AVIF brands; some encoders emit the generic
  // HEIF brands mif1/msf1 as the major brand with avif only in the (unread)
  // compatible-brands list — accept those too so valid files aren't rejected.
  const isHeifImageBrand =
    boxType === 'ftyp' && ['avif', 'avis', 'mif1', 'msf1'].includes(brand.toLowerCase());

  if (kind === 'image') {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;            // JPEG
    if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return true;                             // PNG
    if (ascii(0, 4) === 'GIF8') return true;                                                 // GIF
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return true;                      // WebP
    if (isHeifImageBrand) return true;                                                       // AVIF/HEIF
    return false;
  }

  // video: WebM (EBML) or an ISO base-media container that isn't a HEIF image.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true; // WebM
  return isIsoBmff && !isHeifImageBrand;                                                     // MP4/MOV/M4V
};

// Upload ceilings. Exported because the editors render them as guidance next
// to the file picker, and a hardcoded string there is exactly how the UI came
// to promise "500 MB max" for months after the real cap became 150 MB.
// Deriving the label from the constant makes that drift impossible.
//
// These are mirrored by the buckets' own file_size_limit (migration
// 20260818192338), so the limit holds even against a client that skips the
// editor. Change one, change the other.
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

// Deliberately far below what Storage would physically accept. A bucket limit
// is the point past which an upload is rejected; it is not a sensible thing to
// serve. At the old 500 MB this cap let through four films totalling 1.1 GB,
// one of them 397 MB, streamed to phones over mobile data and billed as egress
// on every play. Re-encoded (H.264 CRF 23, 1080p cap, faststart) the same four
// came to 282 MB, the largest 88 MB.
//
// 150 MB leaves comfortable headroom over that 88 MB while making the old
// failure mode impossible. A legitimate film that genuinely exceeds this wants
// re-encoding, not a bigger number. Raising it is a decision about bandwidth
// cost, not a bug fix.
export const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB

/** Megabytes, for rendering a cap in the UI. */
export const asMb = (bytes: number): number => Math.round(bytes / (1024 * 1024));

type UploadKind = 'image' | 'video';

type UploadUserFileOptions = {
  /** 'articles' | 'avatars' — the storage bucket to write to. */
  bucket: string;
  /** What the file must be — controls extension allowlist + MIME check. */
  kind: UploadKind;
  /** Authenticated user id. RLS requires the path to live under this folder. */
  userId: string;
  /**
   * Optional segment that is prefixed under the user folder, e.g. 'carousels'.
   * Must already be allowed by the storage RLS policy.
   */
  subfolder?: string;
  /** Max bytes — falls back to a kind-specific default if omitted. */
  maxBytes?: number;
  /** Called with 0–100 as the file goes up. A film takes minutes: say how far along it is. */
  onProgress?: (percent: number) => void;
  /** Stops an upload with `onProgress` on its way; it then fails with an AbortError. */
  signal?: AbortSignal;
};

/**
 * supabase-js's own upload request (same address, headers and form), sent
 * with XMLHttpRequest: fetch, which the library uses, can't report how much
 * of a body has gone up.
 */
const uploadWithProgress = async (bucket: string, path: string, file: File, cacheControl: string, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<void> => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(say('Please sign in again.', 'Autentifică-te din nou.'));
  const form = new FormData();
  form.append('cacheControl', cacheControl);
  form.append('', file);
  await new Promise<void>((resolve, reject) => {
    const failed = () => reject(new Error(say('The upload was interrupted. Please check your connection and try again.', 'Încărcarea s-a întrerupt. Verifică-ți conexiunea și încearcă din nou.')));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseUrl}/storage/v1/object/${bucket}/${path}`);
    xhr.setRequestHeader('apikey', supabaseAnonKey);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(Math.min(99, Math.floor((e.loaded / e.total) * 100))); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(100); resolve(); return; }
      let message = '';
      try { message = (JSON.parse(xhr.responseText) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
      if (message) reject(new Error(message)); else failed();
    };
    const stopped = () => reject(new DOMException('The upload was stopped', 'AbortError'));
    xhr.onerror = failed;
    xhr.onabort = stopped;
    if (signal?.aborted) { stopped(); return; }
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
};

type UploadUserFileResult = {
  publicUrl: string;
  /** Path inside the bucket; useful for cleanup on rollback. */
  storagePath: string;
};

/**
 * Uploads a film's subtitles: WebVTT text already checked and converted by
 * prepareSubtitleFile (lib/subtitles). Same folder scheme as the film itself,
 * stories/<kind>/<user id>/<random id>, which the storage policies for the
 * articles bucket already cover.
 */
export const uploadSubtitleFile = async (vtt: string, userId: string): Promise<UploadUserFileResult> => {
  if (!userId) throw new Error('Not authenticated');
  const path = `stories/subtitles/${userId}/${crypto.randomUUID()}.vtt`;
  const { error } = await supabase.storage
    .from('articles')
    .upload(path, new Blob([vtt], { type: 'text/vtt' }), { contentType: 'text/vtt', cacheControl: '31536000', upsert: false });
  if (error) {
    // The bucket refuses text/vtt until migration 20261102140000 has run.
    if (/mime|type/i.test(error.message)) {
      throw new Error(say('The archive did not accept this subtitle file.', 'Arhiva nu a acceptat acest fișier de subtitrare.'));
    }
    throw error;
  }
  const { data } = supabase.storage.from('articles').getPublicUrl(path);
  return { publicUrl: data.publicUrl, storagePath: path };
};

/**
 * Validates a user-supplied file against an extension allowlist and MIME
 * prefix, then uploads it to a UUID-named path under the user's folder.
 *
 * Throws Error on validation failure or upload failure. Callers should
 * surface a localized message to the user.
 */
export const uploadUserFile = async (
  file: File,
  opts: UploadUserFileOptions
): Promise<UploadUserFileResult> => {
  const { bucket, kind, userId, subfolder } = opts;
  if (!userId) throw new Error(say('Please sign in again.', 'Autentifică-te din nou.'));

  const allowedExtensions = kind === 'image' ? IMAGE_EXTENSIONS : VIDEO_EXTENSIONS;
  const allowedMime = kind === 'image' ? IMAGE_MIME_PREFIXES : VIDEO_MIME_PREFIXES;
  const maxBytes = opts.maxBytes ?? (kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES);

  if (!file) throw new Error(say('No file was chosen.', 'Nu a fost ales niciun fișier.'));
  const mb = (maxBytes / (1024 * 1024)).toFixed(0);
  if (file.size > maxBytes) {
    throw new Error(say(`This file is too large (the limit is ${mb} MB).`, `Fișierul este prea mare (limita este ${mb} MB).`));
  }

  // iPhones save photos as HEIC, which browsers cannot show: say what to do
  // rather than "unsupported".
  const rawExtension = (file.name.split('.').pop() || '').toLowerCase();
  if (kind === 'image' && (['heic', 'heif'].includes(rawExtension) || /^image\/hei[cf]/.test(file.type))) {
    throw new Error(say(
      'HEIC photos cannot be shown on the web. Export it as JPEG first (on an iPhone: Settings → Camera → Formats → Most Compatible, or share it as JPEG).',
      'Fotografiile HEIC nu pot fi afișate pe web. Exportă-o mai întâi ca JPEG (pe iPhone: Setări → Cameră → Formate → Cel mai compatibil, sau trimite-o ca JPEG).',
    ));
  }

  const mimeOk = allowedMime.some((prefix) => file.type.startsWith(prefix));
  if (!mimeOk) throw new Error(say('This kind of file is not supported here.', 'Acest tip de fișier nu este acceptat aici.'));

  if (!(allowedExtensions as readonly string[]).includes(rawExtension)) {
    throw new Error(say(
      `Files ending in .${rawExtension || '?'} are not supported (use ${allowedExtensions.join(', ')}).`,
      `Fișierele cu extensia .${rawExtension || '?'} nu sunt acceptate (folosește ${allowedExtensions.join(', ')}).`,
    ));
  }

  // Extension and MIME type both come from the client; also sniff the first
  // bytes so a mislabeled file fails fast instead of uploading.
  if (!(await matchesMagicBytes(file, kind))) {
    throw new Error(say('The content of this file does not match its type.', 'Conținutul fișierului nu corespunde tipului său.'));
  }

  const id = crypto.randomUUID();

  const path = subfolder
    ? `${subfolder}/${userId}/${id}.${rawExtension}`
    : `${userId}/${id}.${rawExtension}`;

  // Story media are stored under random ids and never overwritten in place,
  // so a year's cache is safe; Supabase's default is an hour. Avatars keep
  // the default, so a deleted account's picture doesn't linger in caches.
  const cacheControl = bucket === 'articles' ? '31536000' : '3600';
  if (opts.onProgress) {
    await uploadWithProgress(bucket, path, file, cacheControl, opts.onProgress, opts.signal);
  } else {
    const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, cacheControl });
    if (uploadError) throw uploadError;
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { publicUrl: data.publicUrl, storagePath: path };
};
