/**
 * What the three story editors share: the form behind them, how it is read
 * from a saved story and written back, and what has to be right before it
 * can be saved. No React, so all of it is tested on its own. What belongs to
 * one kind of story is in that kind's StorySpec (text-story.ts,
 * visual-essay.ts, film-story.ts).
 */
import type { Article } from "@/lib/data/story";
import type { StoryInput } from "@/lib/data/save-story";
import { draftFromArticle, draftToPlaceDate, EMPTY_PLACE_DATE, placeDateErrors, type PlaceDateDraft } from "@/lib/atlas/place-date";
import type { StoryKind } from "@/lib/story-draft";

export type Lang = "en" | "ro";

export type StoryForm = {
  titleEn: string;
  titleRo: string;
  /** The shelf. */
  categoryId: string;
  /** The county, "" for none. */
  location: string;
  placeDate: PlaceDateDraft;
  /** "About this story". */
  note: { en: string; ro: string };
  published: boolean;
  /** A datetime-local value, "" when the story is not scheduled. */
  publishAt: string;
};

const EMPTY_STORY: StoryForm = {
  titleEn: "",
  titleRo: "",
  categoryId: "",
  location: "",
  placeDate: EMPTY_PLACE_DATE,
  note: { en: "", ro: "" },
  published: false,
  publishAt: "",
};

/** `live` errors are shown as soon as they are true, not only after a save was tried. */
export type FieldError = { field: string; message: string; live?: boolean };

/** Something a finished story has. The list advises; it never stops a save. */
export type CheckItem = { label: string; done: boolean };

/** A form as a save sends it; the status and the schedule join it there. */
type Written = Omit<StoryInput, "isPublished" | "publishAt">;
type SharedPart = Pick<Written, "titleEn" | "titleRo" | "categoryId" | "location" | "placeDate" | "note">;

/** Everything one kind of story adds to the form. */
export type StorySpec<Own extends object> = {
  kind: StoryKind;
  empty: Own;
  read: (article: Article) => Own;
  /** From a copy kept in the browser: today's shape, or an earlier editor's. */
  revive: (kept: Record<string, unknown>) => Own;
  write: (form: Own) => Omit<Written, keyof SharedPart>;
  /** The address of every file the story points at. */
  files: (form: Own) => string[];
  errors: (form: Own, lang: Lang) => FieldError[];
  checklist: (form: Own, lang: Lang) => CheckItem[];
  /** What the author reads once it is saved. */
  saved: Record<Lang, { draft: string; changes: string; scheduled: string; published: string }>;
};

export const emptyStory = <Own extends object>(spec: StorySpec<Own>): StoryForm & Own => ({ ...EMPTY_STORY, ...spec.empty });

export const readStory = <Own extends object>(spec: StorySpec<Own>, a: Article): StoryForm & Own => ({
  titleEn: a.titleEn ?? "",
  titleRo: a.titleRo ?? "",
  categoryId: a.categoryId ?? "",
  location: a.location ?? "",
  placeDate: draftFromArticle(a),
  note: { en: a.noteEn ?? "", ro: a.noteRo ?? "" },
  published: !!a.isPublished,
  publishAt: a.isPublished ? "" : toLocalInput(a.publishAt),
  ...spec.read(a),
});

/** A kept copy as a whole form again, whatever was added to the editor since. */
export const reviveStory = <Own extends object>(spec: StorySpec<Own>, kept: Record<string, unknown>): StoryForm & Own => {
  const k = kept as Partial<StoryForm>;
  return {
    titleEn: k.titleEn ?? "",
    titleRo: k.titleRo ?? "",
    categoryId: k.categoryId ?? "",
    location: k.location ?? "",
    placeDate: { ...EMPTY_PLACE_DATE, ...k.placeDate },
    note: { ...EMPTY_STORY.note, ...k.note },
    published: !!k.published,
    publishAt: k.published ? "" : k.publishAt ?? "",
    ...spec.revive(kept),
  };
};

export const writeStory = <Own extends object>(spec: StorySpec<Own>, form: StoryForm & Own): Written => ({
  titleEn: form.titleEn,
  titleRo: form.titleRo,
  categoryId: form.categoryId,
  location: form.location || undefined,
  placeDate: draftToPlaceDate(form.placeDate),
  note: form.note,
  ...spec.write(form),
});

/** Everything that keeps the story from being saved, in the order of the page. */
export const storyErrors = <Own extends object>(spec: StorySpec<Own>, form: StoryForm & Own, lang: Lang, isAdmin: boolean): FieldError[] => {
  const en = lang === "en";
  const errors: FieldError[] = [];
  if (!form.titleEn.trim()) errors.push({ field: "titleEn", message: en ? "The English title is missing." : "Lipsește titlul în engleză." });
  if (!form.titleRo.trim()) errors.push({ field: "titleRo", message: en ? "The Romanian title is missing." : "Lipsește titlul în română." });
  if (!form.categoryId) errors.push({ field: "categoryId", message: en ? "Choose a shelf." : "Alege un raft." });
  errors.push(...spec.errors(form, lang), ...placeDateErrors(form.placeDate, lang));
  // Only an editor sets the status, so only an editor can get it wrong.
  const schedule = isAdmin ? scheduleProblem(form.published, form.publishAt, lang) : null;
  if (schedule) errors.push({ field: "publishAt", message: schedule, live: true });
  return errors;
};

export const storyChecklist = <Own extends object>(spec: StorySpec<Own>, form: StoryForm & Own, lang: Lang): CheckItem[] => {
  const en = lang === "en";
  return [
    { label: en ? "A title in English" : "Un titlu în engleză", done: !!form.titleEn.trim() },
    { label: en ? "A title in Romanian" : "Un titlu în română", done: !!form.titleRo.trim() },
    ...spec.checklist(form, lang),
    { label: en ? "A place on the map" : "Un loc pe hartă", done: !!form.location || !!form.placeDate.coords.trim() },
  ];
};

// ------------------------------------------------------------------ lists

export const insertAt = <T>(list: T[], index: number, item: T): T[] => [...list.slice(0, index), item, ...list.slice(index)];
export const moveItem = <T>(list: T[], from: number, to: number): T[] => insertAt(list.filter((_, i) => i !== from), to, list[from]);

// ------------------------------------------------------------- publishing

export type PublishStatus = "draft" | "scheduled" | "published";

export const statusFrom = (published: boolean, publishAt: string): PublishStatus =>
  published ? "published" : publishAt ? "scheduled" : "draft";

/** An instant as a datetime-local value (the editor's own clock, to the minute), and back. */
export const toLocalInput = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value: string): string | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** What is wrong with the schedule, or null. Only a scheduled story has one. */
export const scheduleProblem = (published: boolean, publishAt: string, lang: Lang, now = Date.now()): string | null => {
  if (statusFrom(published, publishAt) !== "scheduled") return null;
  const iso = fromLocalInput(publishAt);
  if (!iso) return lang === "en" ? "Choose the day and time it should go out." : "Alege ziua și ora la care să apară.";
  if (Date.parse(iso) <= now) {
    return lang === "en" ? "That time has passed. Choose a later one, or publish it now." : "Ora aceea a trecut. Alege una mai târzie sau publică acum.";
  }
  return null;
};
