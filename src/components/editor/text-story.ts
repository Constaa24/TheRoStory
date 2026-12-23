import { CHAPTER_DELIMITER, parseChapters, type ArticleSubtype, type StoryMoment } from "@/lib/data/story";
import { foreignMediaMessage, isArchiveMediaUrl } from "@/lib/data/storage";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";
import type { StorySpec } from "./story-form";

/** An essay, a short story or a poem: up to ten chapters in two languages. */
export type Moment = Record<"when_en" | "when_ro" | "label_en" | "label_ro", string>;
export type Chapter = { en: string; ro: string; moment: Moment };
export type TextForm = { subtype: ArticleSubtype; mediaUrl: string; chapters: Chapter[] };

export const MAX_CHAPTERS = 10;
/**
 * The chapters are stored joined, and the whole may hold CONTENT_MAX
 * characters (a CHECK in the database), delimiters included.
 */
export const CHAPTER_MAX = Math.floor(
  (ARTICLE_LIMITS.CONTENT_MAX - (MAX_CHAPTERS - 1) * CHAPTER_DELIMITER.length) / MAX_CHAPTERS,
);

const EMPTY_MOMENT: Moment = { when_en: "", when_ro: "", label_en: "", label_ro: "" };
export const EMPTY_CHAPTER: Chapter = { en: "", ro: "", moment: EMPTY_MOMENT };

const hasText = (c: Chapter): boolean => !!(c.en.trim() || c.ro.trim());

/** Only what was filled in, without spaces around it. */
const filledIn = (moment: Moment): Partial<Moment> =>
  Object.fromEntries(Object.entries(moment).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));

/** Chapters kept apart by language (the database, and copies from before 23 December 2026), side by side. */
const pair = (en: string[], ro: string[], momentOf: (i: number) => Partial<StoryMoment> | undefined): Chapter[] => {
  const chapters = Array.from({ length: Math.max(en.length, ro.length, 1) }, (_, i): Chapter => {
    const m = momentOf(i);
    return {
      en: en[i] ?? "",
      ro: ro[i] ?? "",
      moment: m ? { when_en: m.when_en ?? "", when_ro: m.when_ro ?? "", label_en: m.label_en ?? "", label_ro: m.label_ro ?? "" } : EMPTY_MOMENT,
    };
  });
  while (chapters.length > 1 && !hasText(chapters[chapters.length - 1])) chapters.pop();
  return chapters;
};

export const textStory: StorySpec<TextForm> = {
  kind: "text",
  empty: { subtype: "essay", mediaUrl: "", chapters: [EMPTY_CHAPTER] },

  read: (a) => ({
    subtype: a.subtype ?? "essay",
    mediaUrl: a.mediaUrl ?? "",
    chapters: pair(parseChapters(a.contentEn ?? ""), parseChapters(a.contentRo ?? ""), (i) => a.moments?.find((m) => m.chapter === i)),
  }),

  revive: (kept) => {
    const k = kept as Partial<TextForm> & { chaptersEn?: string[]; chaptersRo?: string[]; moments?: Moment[] };
    return {
      subtype: k.subtype ?? "essay",
      mediaUrl: k.mediaUrl ?? "",
      chapters: k.chapters?.length ? k.chapters : pair(k.chaptersEn ?? [], k.chaptersRo ?? [], (i) => k.moments?.[i]),
    };
  },

  write: ({ subtype, mediaUrl, chapters }) => {
    // Empty chapters are left out; the moments are numbered after that.
    const filled = chapters.filter(hasText);
    const moments = filled
      .map((c, chapter) => ({ chapter, ...filledIn(c.moment) }))
      .filter((m) => m.when_en || m.when_ro);
    return {
      type: "text",
      subtype,
      contentEn: filled.map((c) => c.en).join(CHAPTER_DELIMITER),
      contentRo: filled.map((c) => c.ro).join(CHAPTER_DELIMITER),
      mediaUrl: mediaUrl || null,
      moments: moments.length ? moments : null,
    };
  },

  files: ({ mediaUrl }) => [mediaUrl],

  errors: ({ mediaUrl, chapters }, lang) => {
    const en = lang === "en";
    return [
      ...(isArchiveMediaUrl(mediaUrl) ? [] : [{ field: "mediaUrl", message: foreignMediaMessage(lang), live: true }]),
      ...(chapters.some(hasText) ? [] : [{ field: "chapters", message: en ? "Write at least one chapter." : "Scrie cel puțin un capitol." }]),
      ...chapters.flatMap(({ moment: m }, i) =>
        (m.label_en.trim() || m.label_ro.trim()) && !m.when_en.trim() && !m.when_ro.trim()
          ? [{
            field: `moment-${i}`,
            message: en
              ? `Chapter ${i + 1}: the moment needs its date (“1383”, “Today”).`
              : `Capitolul ${i + 1}: momentul are nevoie de o dată („1383”, „Astăzi”).`,
          }]
          : []),
    ];
  },

  checklist: ({ mediaUrl, chapters }, lang) => {
    const en = lang === "en";
    const filled = chapters.filter(hasText);
    return [
      { label: en ? "The text in both languages" : "Textul în ambele limbi", done: filled.length > 0 && filled.every((c) => c.en.trim() && c.ro.trim()) },
      { label: en ? "A cover picture" : "O imagine de copertă", done: !!mediaUrl },
    ];
  },

  saved: {
    en: { draft: "Story saved as a draft.", changes: "Story saved.", scheduled: "Story scheduled.", published: "Story published." },
    ro: { draft: "Povestea a fost salvată ca ciornă.", changes: "Povestea a fost salvată.", scheduled: "Povestea a fost programată.", published: "Povestea a fost publicată." },
  },
};
