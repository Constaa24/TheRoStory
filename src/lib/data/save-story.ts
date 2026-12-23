/**
 * What the story editors read and write. The form holds the rules an author
 * can break (components/editor/story-form.ts) and the database has the last
 * word (the CHECK constraints on public.articles); nothing is checked a third
 * time here.
 */
import { say } from '../locale';
import { invalidatePublicContentCache } from './archive';
import { supabase } from './client';
import { fromRow, requireRows, type Row } from './rows';
import type { Article, ArticleSubtype, FilmChapter, MediaCaption, StoryMoment } from './story';

// The database's own limits, for the fields to stop at.

export const ARTICLE_LIMITS = {
  TITLE_MAX: 200,
  /** Each language's whole text: about ten thousand words. */
  CONTENT_MAX: 50_000,
  MEDIA_URL_MAX: 2_000,
  MEDIA_URLS_MAX: 30,
  MEDIA_CAPTION_MAX: 500,
} as const;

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

/** "About this story", in each language. */
export const NOTE_MAX = 800;
export const FILM_LIMITS = { CHAPTERS_MAX: 30, CHAPTER_TITLE_MAX: 80, TIME_MAX: 86_400 } as const;
export const MOMENT_LIMITS = { WHEN_MAX: 24, LABEL_MAX: 60 } as const;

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

/** A story as an editor sends it. */
export type StoryInput = {
  type: 'text' | 'video' | 'carousel';
  /** Text stories only. */
  subtype?: ArticleSubtype | null;
  titleEn: string;
  titleRo: string;
  contentEn: string;
  contentRo: string;
  categoryId: string;
  isPublished: boolean;
  location?: string;
  mediaUrl?: string | null;
  posterUrl?: string | null;
  mediaUrls?: string[];
  mediaCaptions?: MediaCaption[];
  placeDate: ArticlePlaceDate;
  /** "About this story". */
  note: { en: string; ro: string };
  /** A film's subtitles and chapters. */
  film?: { subtitlesEnUrl: string | null; subtitlesRoUrl: string | null; chapters: FilmChapter[] | null };
  /** A text story's dated moments. */
  moments?: StoryMoment[] | null;
  /**
   * When a draft should publish itself (ISO), or null for no schedule. Left
   * out by a writer: only an admin's is kept, the database sees to it.
   */
  publishAt?: string | null;
};

const text = (value: string | null | undefined): string | null => value?.trim() || null;

/** A saved story's row, apart from what only its first save sets. */
const storyRow = (s: StoryInput): Row => ({
  title_en: s.titleEn.trim(),
  title_ro: s.titleRo.trim(),
  content_en: s.contentEn,
  content_ro: s.contentRo,
  category_id: s.categoryId,
  location: text(s.location),
  media_url: s.mediaUrl ?? null,
  poster_url: s.posterUrl ?? null,
  media_urls: s.mediaUrls ?? null,
  media_captions: s.mediaCaptions ?? null,
  subtype: s.type === 'text' ? (s.subtype ?? null) : null,
  is_published: s.isPublished,
  lat: s.placeDate.lat,
  lng: s.placeDate.lng,
  place_name_en: text(s.placeDate.placeNameEn),
  place_name_ro: text(s.placeDate.placeNameRo),
  year_start: s.placeDate.yearStart,
  year_end: s.placeDate.yearEnd,
  era_label_en: text(s.placeDate.eraLabelEn),
  era_label_ro: text(s.placeDate.eraLabelRo),
  timeless: s.placeDate.timeless,
  note_en: text(s.note.en),
  note_ro: text(s.note.ro),
  ...(s.film && {
    subtitles_en_url: s.film.subtitlesEnUrl || null,
    subtitles_ro_url: s.film.subtitlesRoUrl || null,
    // Kept in the order they are watched, whatever order they were typed in.
    film_chapters: s.film.chapters?.length ? [...s.film.chapters].sort((a, b) => a.t - b.t) : null,
  }),
  ...(s.moments !== undefined && { moments: s.moments }),
  // A published story has no schedule left to keep.
  ...(s.publishAt !== undefined && { publish_at: s.isPublished ? null : s.publishAt }),
});

export const newArticleId = (): string => `art_${crypto.randomUUID()}`;

/**
 * Saves a new story. The editor keeps one id for as long as it is open: when
 * the answer to a first try was lost on the way, the story is already there,
 * and the second try updates it instead of making a twin. The database puts
 * the dates on it: a clock that isn't its own once dated a story as changed
 * before it was published.
 */
export const createArticle = async (story: StoryInput, id: string, userId: string): Promise<void> => {
  const { error } = await supabase.from('articles').insert({ id, user_id: userId, type: story.type, ...storyRow(story) });
  // 23505: a row with this id exists already.
  if (error?.code === '23505') return updateArticle(story, id);
  if (error) throw error;
  invalidatePublicContentCache();
};

/** The story was saved elsewhere after the editor read it. */
export class StoryChangedError extends Error {
  constructor() {
    super(say('This story was changed after you opened it.', 'Povestea a fost modificată după ce ai deschis-o.'));
    this.name = 'StoryChangedError';
  }
}

/**
 * Saves a story that exists. With `ifUnchangedSince` (the updated_at the
 * editor read), only when nobody saved it in the meantime.
 */
export const updateArticle = async (story: StoryInput, id: string, ifUnchangedSince?: string | null): Promise<void> => {
  let query = supabase.from('articles').update(storyRow(story)).eq('id', id);
  if (ifUnchangedSince) query = query.eq('updated_at', ifUnchangedSince);
  const { data, error } = await query.select('id');
  if (error) throw error;
  if (ifUnchangedSince && !data?.length) {
    // Nothing matched: changed since, or gone, or no longer this author's.
    const { data: now } = await supabase.from('articles').select('updated_at').eq('id', id).maybeSingle();
    if (now && now.updated_at !== ifUnchangedSince) throw new StoryChangedError();
  }
  requireRows(data, 'story');
  invalidatePublicContentCache();
};

/**
 * The story as it would read once saved, for the editors' Preview: the row a
 * save would write, as an Article. `createdAt` is the date readers would see.
 */
export const previewArticle = (story: StoryInput, at: { id: string; createdAt: string; userId: string }): Article =>
  fromRow<Article>({
    id: at.id, user_id: at.userId, type: story.type, ...storyRow(story), created_at: at.createdAt, updated_at: at.createdAt,
  });

/** A story to edit, drafts included; null when it isn't there, or isn't this person's to see. */
export const fetchAnyArticle = async (id: string): Promise<Article | null> => {
  const { data, error } = await supabase.from('articles').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? fromRow<Article>(data) : null;
};
