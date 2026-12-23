/** What the site is made of: stories, shelves, journeys and notes, and the few rules for reading them. */

export type Category = {
  id: string;
  nameEn: string;
  nameRo: string;
  slug: string;
  createdAt: string;
  descriptionEn?: string | null;
  descriptionRo?: string | null;
  /** The shelf's place in the site's order. */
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

/** How a text story reads. None is an essay. */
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
  /** The county. */
  location?: string;
  // Place and time, for the Atlas.
  lat?: number | null;
  lng?: number | null;
  placeNameEn?: string | null;
  placeNameRo?: string | null;
  yearStart?: number | null;
  yearEnd?: number | null;
  eraLabelEn?: string | null;
  eraLabelRo?: string | null;
  timeless?: boolean;
  // "About this story".
  noteEn?: string | null;
  noteRo?: string | null;
  // A film's subtitles and chapters.
  subtitlesEnUrl?: string | null;
  subtitlesRoUrl?: string | null;
  filmChapters?: FilmChapter[] | null;
  /** A text story's dated moments. */
  moments?: StoryMoment[] | null;
  /** When a draft publishes itself. */
  publishAt?: string | null;
  /**
   * When the story first went public; null for one that never has. That
   * first publication also sets createdAt, the date readers see.
   */
  firstPublishedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
};

/**
 * A story as the site's lists carry it: what a card draws, and the text in
 * the reader's language only, or none at all where the card doesn't use it
 * (see lib/data/archive.ts). The whole story is read on its own page.
 */
export type ArticleCard =
  Pick<Article,
    | 'id' | 'titleEn' | 'titleRo' | 'type' | 'subtype' | 'mediaUrl' | 'posterUrl' | 'mediaUrls'
    | 'location' | 'categoryId' | 'createdAt'
    | 'lat' | 'lng' | 'placeNameEn' | 'placeNameRo' | 'yearStart' | 'yearEnd' | 'eraLabelEn' | 'eraLabelRo' | 'timeless'
  > & Partial<Pick<Article, 'contentEn' | 'contentRo' | 'mediaCaptions'>>;

/**
 * The date readers see on a story that has already been published, or null
 * for one that hasn't: the database dates a story the moment it first goes
 * public (or its scheduled time), not when its draft was begun.
 */
export const publicationDate = (a: Pick<Article, 'createdAt' | 'firstPublishedAt'>): string | null =>
  a.firstPublishedAt ? a.createdAt : null;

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

/** A field kept in two languages, in the one asked for: getLocalized(story, 'title', 'ro'). */
export const getLocalized = (obj: Record<string, unknown>, field: string, lang: 'en' | 'ro'): string => {
  const localizedKey = `${field}${lang === 'en' ? 'En' : 'Ro'}`;
  return String(obj[localizedKey] ?? obj[field] ?? '');
};

/** What stands between a text story's chapters in the database. */
export const CHAPTER_DELIMITER = '|||CHAPTER|||';

export const parseChapters = (content: string): string[] => (content || '').split(CHAPTER_DELIMITER);
