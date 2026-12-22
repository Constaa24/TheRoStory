/**
 * Unsaved work in the story editors.
 *
 * The copy: while the form differs from the saved story, the editor keeps a
 * copy of it in this browser's localStorage, so a closed tab, a crash or a
 * stray click away doesn't lose the work; opening the story again offers it
 * back. One copy per person, editor and story. It goes when the story is
 * saved, when it is discarded, when its person signs out, and after 30 days.
 * (Privacy, "Cookies and local storage", says so.)
 *
 * The preview: a tab that shows the story as readers will see it, unsaved
 * changes included. It keeps nothing: it asks the open editor for the story
 * over a BroadcastChannel and the editor answers, and again after each
 * change.
 */
import type { Article } from "@/lib/supabase";

export type StoryKind = "text" | "video" | "carousel";

const DRAFT_PREFIX = "rostory_story_draft:";
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type StoredDraft<F> = {
  v: 1;
  /** When the copy was last written. */
  savedAt: string;
  /** The saved story's updated_at when these edits began; null for a new story. */
  baseUpdatedAt: string | null;
  form: F;
};

export const draftKey = (userId: string, kind: StoryKind, storyId: string | null): string =>
  `${DRAFT_PREFIX}${userId}:${kind}:${storyId ?? "new"}`;

/**
 * A new story has no id yet, so each open "new story" tab takes a slot of its
 * own: "new", "new-2"... With one name for all of them, two tabs overwrote
 * each other's copy. The slot is a lock the browser lets go when the tab
 * closes or crashes. A slot whose copy nobody has open comes first, so what
 * an earlier visit left is offered back before an empty form is started.
 */
const NEW_SLOTS = ["new", "new-2", "new-3", "new-4", "new-5", "new-6", "new-7", "new-8"];

export const isNewSlot = (id: string): boolean => NEW_SLOTS.includes(id);

/** False in a browser without locks: every new story shares "new" there. */
export const hasNewSlots = (): boolean => typeof navigator !== "undefined" && !!navigator.locks;

/** Takes a free slot and holds it until `released` settles. */
export const claimNewSlot = async (userId: string, kind: StoryKind, released: Promise<void>): Promise<string> => {
  const holdsCopy = (slot: string) => readDraft(draftKey(userId, kind, slot)) !== null;
  const kept = NEW_SLOTS.filter(holdsCopy);
  for (const slot of [...kept, ...NEW_SLOTS.filter((s) => !kept.includes(s))]) {
    const got = await new Promise<boolean>((resolve) => {
      navigator.locks
        .request(`rostory-editor:${userId}:${kind}:${slot}`, { ifAvailable: true }, (lock) => {
          resolve(lock !== null);
          return lock ? released : undefined;
        })
        .catch(() => resolve(false));
    });
    if (got) return slot;
  }
  return NEW_SLOTS[0];
};

/** The copy under `key`, or null. A copy that is too old or unreadable is removed. */
export const readDraft = <F>(key: string, now = Date.now()): StoredDraft<F> | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<StoredDraft<F>> | null;
    const at = typeof d?.savedAt === "string" ? Date.parse(d.savedAt) : NaN;
    if (!d || d.v !== 1 || !d.form || typeof d.form !== "object" || Number.isNaN(at) || now - at > DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return d as StoredDraft<F>;
  } catch {
    return null;
  }
};

/** The newsletter desk keeps its letter-in-progress under this key (DeskNewsletter). */
export const DISPATCH_DRAFT_KEY = "rostory_dispatch_draft";

// After signing out nothing more may be written: an editor still on screen
// writes once more as it unmounts, which would bring the copy back right
// after sign-out removed it. Signing in again lifts the block.
let writesBlocked = false;
export const blockDraftWrites = (): void => { writesBlocked = true; };
export const allowDraftWrites = (): void => { writesBlocked = false; };

/** False when the browser won't store it (blocked, private, or full). */
export const writeDraft = <F>(key: string, d: StoredDraft<F>): boolean => {
  if (writesBlocked) return false;
  try {
    localStorage.setItem(key, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
};

export const removeDraft = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage blocked: nothing was kept */
  }
};

const draftKeys = (): string[] => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(DRAFT_PREFIX)) keys.push(k);
    }
    return keys;
  } catch {
    return [];
  }
};

/** Removes every copy older than 30 days, whoever's. */
export const pruneDrafts = (now = Date.now()): void => {
  for (const k of draftKeys()) readDraft(k, now);
};

/** On signing out, that person's copies go too (or everyone's, without an id). */
export const clearStoryDrafts = (userId?: string): void => {
  const mine = userId ? `${DRAFT_PREFIX}${userId}:` : DRAFT_PREFIX;
  for (const k of draftKeys()) if (k.startsWith(mine)) removeDraft(k);
  // The editor's unsent newsletter is the editor's own, too.
  removeDraft(DISPATCH_DRAFT_KEY);
};

/** A reader's half-written notes, kept in the tab (see ArticleComments). */
export const NOTE_DRAFT_PREFIX = "rostory_note_draft:";

/** On signing out, the half-written notes in this tab go too. */
export const clearNoteDrafts = (): void => {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i));
    for (const k of keys) if (k?.startsWith(NOTE_DRAFT_PREFIX)) sessionStorage.removeItem(k);
  } catch {
    /* storage blocked: nothing was kept */
  }
};

/** Whether the story was saved (from anywhere) after the copy's edits began. */
export const savedSince = (d: Pick<StoredDraft<unknown>, "baseUpdatedAt">, updatedAt: string | null | undefined): boolean =>
  !!d.baseUpdatedAt && !!updatedAt && Date.parse(updatedAt) > Date.parse(d.baseUpdatedAt);

// ---------------------------------------------------------------- the preview

export const PREVIEW_CHANNEL = "rostory-story-preview";

export type PreviewMessage =
  /** A preview tab asks for its story. */
  | { type: "want"; key: string }
  /** An editor has opened (or reopened) that story: a waiting preview asks again. */
  | { type: "open"; key: string }
  /** The story as it would be saved; `dirty` when that isn't what is saved yet. */
  | { type: "story"; key: string; article: Article; dirty: boolean }
  /** The editor was closed. */
  | { type: "closed"; key: string };

export const previewKey = (kind: StoryKind, storyId: string | null): string => `${kind}:${storyId ?? "new"}`;

export const previewPath = (kind: StoryKind, storyId: string | null): string =>
  `/admin/preview?story=${encodeURIComponent(previewKey(kind, storyId))}`;

/** Where a preview's story is edited: the way back from the preview tab. */
export const editorPathForKey = (key: string): string => {
  const [kind, id] = key.split(":");
  const base = kind === "video" ? "/admin/video-story" : kind === "carousel" ? "/admin/carousel-story" : "/admin/text-story";
  return !id || isNewSlot(id) ? `${base}/create` : `${base}/edit/${encodeURIComponent(id)}`;
};
