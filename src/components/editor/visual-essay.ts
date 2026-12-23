import type { MediaCaption } from "@/lib/data/story";
import { foreignMediaMessage, isArchiveMediaUrl } from "@/lib/data/storage";
import type { StorySpec } from "./story-form";

/** A sequence of pictures, each with its caption. */
export type Frame = { url: string; en: string; ro: string };
export type EssayForm = { descriptionEn: string; descriptionRo: string; posterUrl: string; frames: Frame[] };

const framesFrom = (urls: string[], captions: (MediaCaption | null | undefined)[] | null | undefined): Frame[] =>
  urls.map((url, i) => ({ url, en: captions?.[i]?.en ?? "", ro: captions?.[i]?.ro ?? "" }));

export const visualEssay: StorySpec<EssayForm> = {
  kind: "carousel",
  empty: { descriptionEn: "", descriptionRo: "", posterUrl: "", frames: [] },

  read: (a) => ({
    descriptionEn: a.contentEn ?? "",
    descriptionRo: a.contentRo ?? "",
    posterUrl: a.posterUrl ?? "",
    frames: framesFrom(a.mediaUrls ?? (a.mediaUrl ? [a.mediaUrl] : []), a.mediaCaptions),
  }),

  revive: (kept) => {
    // Copies from before 23 December 2026 kept pictures and captions in two lists.
    const k = kept as Partial<EssayForm> & { items?: string[]; mediaCaptions?: MediaCaption[] };
    return {
      descriptionEn: k.descriptionEn ?? "",
      descriptionRo: k.descriptionRo ?? "",
      posterUrl: k.posterUrl ?? "",
      frames: k.frames ?? framesFrom(k.items ?? [], k.mediaCaptions),
    };
  },

  write: ({ descriptionEn, descriptionRo, posterUrl, frames }) => ({
    type: "carousel",
    contentEn: descriptionEn,
    contentRo: descriptionRo,
    mediaUrl: frames[0]?.url,
    mediaUrls: frames.map((f) => f.url),
    mediaCaptions: frames.some((f) => f.en.trim() || f.ro.trim()) ? frames.map(({ en, ro }) => ({ en, ro })) : undefined,
    posterUrl: posterUrl || null,
  }),

  files: ({ posterUrl, frames }) => [posterUrl, ...frames.map((f) => f.url)],

  errors: ({ posterUrl, frames }, lang) => [
    ...(isArchiveMediaUrl(posterUrl) ? [] : [{ field: "posterUrl", message: foreignMediaMessage(lang), live: true }]),
    ...(frames.length ? [] : [{ field: "frames", message: lang === "en" ? "Add at least one picture." : "Adaugă cel puțin o imagine." }]),
  ],

  checklist: ({ descriptionEn, descriptionRo, frames }, lang) => {
    const en = lang === "en";
    return [
      { label: en ? "An opening line in both languages" : "Un rând de început în ambele limbi", done: !!descriptionEn.trim() && !!descriptionRo.trim() },
      { label: en ? "A caption for every frame, in both languages" : "O legendă pentru fiecare cadru, în ambele limbi", done: frames.length > 0 && frames.every((f) => f.en.trim() && f.ro.trim()) },
    ];
  },

  saved: {
    en: { draft: "Visual essay saved as a draft.", changes: "Visual essay saved.", scheduled: "Visual essay scheduled.", published: "Visual essay published." },
    ro: { draft: "Eseul a fost salvat ca ciornă.", changes: "Eseul a fost salvat.", scheduled: "Eseul a fost programat.", published: "Eseul a fost publicat." },
  },
};
