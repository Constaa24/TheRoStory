import { FILM_LIMITS } from "@/lib/data/save-story";
import { foreignMediaMessage, isArchiveMediaUrl } from "@/lib/data/storage";
import { formatClock, parseClock } from "@/lib/subtitles";
import type { StorySpec } from "./story-form";

export type FilmChapter = { time: string; en: string; ro: string };
/** The address of each language's subtitle file, and where the film's parts begin. */
type FilmExtras = { en: string | null; ro: string | null; chapters: FilmChapter[] };
export type FilmForm = { descriptionEn: string; descriptionRo: string; videoUrl: string; posterUrl: string; film: FilmExtras };

const hasTitle = (c: FilmChapter): boolean => !!(c.en.trim() || c.ro.trim());

export const filmStory: StorySpec<FilmForm> = {
  kind: "video",
  empty: { descriptionEn: "", descriptionRo: "", videoUrl: "", posterUrl: "", film: { en: null, ro: null, chapters: [] } },

  read: (a) => ({
    descriptionEn: a.contentEn ?? "",
    descriptionRo: a.contentRo ?? "",
    videoUrl: a.mediaUrl ?? "",
    posterUrl: a.posterUrl ?? "",
    film: {
      en: a.subtitlesEnUrl ?? null,
      ro: a.subtitlesRoUrl ?? null,
      chapters: (a.filmChapters ?? []).map((c) => ({ time: formatClock(c.t), en: c.en ?? "", ro: c.ro ?? "" })),
    },
  }),

  revive: (kept) => {
    const k = kept as Partial<FilmForm>;
    return {
      descriptionEn: k.descriptionEn ?? "",
      descriptionRo: k.descriptionRo ?? "",
      videoUrl: k.videoUrl ?? "",
      posterUrl: k.posterUrl ?? "",
      film: { en: k.film?.en ?? null, ro: k.film?.ro ?? null, chapters: k.film?.chapters ?? [] },
    };
  },

  write: ({ descriptionEn, descriptionRo, videoUrl, posterUrl, film }) => {
    const chapters = film.chapters
      .filter(hasTitle)
      .map((c) => ({ t: parseClock(c.time) ?? 0, en: c.en.trim() || undefined, ro: c.ro.trim() || undefined }));
    return {
      type: "video",
      contentEn: descriptionEn,
      contentRo: descriptionRo,
      mediaUrl: videoUrl,
      posterUrl: posterUrl || null,
      film: { subtitlesEnUrl: film.en, subtitlesRoUrl: film.ro, chapters: chapters.length ? chapters : null },
    };
  },

  files: ({ videoUrl, posterUrl, film }) => [videoUrl, posterUrl, film.en ?? "", film.ro ?? ""],

  errors: ({ videoUrl, posterUrl, film }, lang) => {
    const en = lang === "en";
    return [
      ...(videoUrl ? [] : [{ field: "videoUrl", message: en ? "Upload the film." : "Încarcă filmul." }]),
      ...(isArchiveMediaUrl(posterUrl) ? [] : [{ field: "posterUrl", message: foreignMediaMessage(lang), live: true }]),
      ...film.chapters.flatMap((c, i) => {
        // An empty row is ignored.
        if (!hasTitle(c) && !c.time.trim()) return [];
        const field = `film-chapter-${i}`;
        const start = parseClock(c.time);
        if (start === null || start > FILM_LIMITS.TIME_MAX) {
          return [{ field, message: en ? `Chapter ${i + 1}: write its start as minutes:seconds, like 1:05.` : `Capitolul ${i + 1}: scrie începutul ca minute:secunde, de exemplu 1:05.` }];
        }
        return hasTitle(c) ? [] : [{ field, message: en ? `Chapter ${i + 1} needs a title.` : `Capitolul ${i + 1} are nevoie de un titlu.` }];
      }),
    ];
  },

  checklist: ({ descriptionEn, descriptionRo, videoUrl, posterUrl }, lang) => {
    const en = lang === "en";
    return [
      { label: en ? "A synopsis in both languages" : "Un sinopsis în ambele limbi", done: !!descriptionEn.trim() && !!descriptionRo.trim() },
      { label: en ? "The film and its poster" : "Filmul și afișul lui", done: !!videoUrl && !!posterUrl },
    ];
  },

  saved: {
    en: { draft: "Film saved as a draft.", changes: "Film saved.", scheduled: "Film scheduled.", published: "Film published." },
    ro: { draft: "Filmul a fost salvat ca ciornă.", changes: "Filmul a fost salvat.", scheduled: "Filmul a fost programat.", published: "Filmul a fost publicat." },
  },
};
