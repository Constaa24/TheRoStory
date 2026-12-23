import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { publicationDate, type Article, type Category } from "@/lib/data/story";
import { fetchCategories } from "@/lib/data/archive";
import { deleteStorageFileIfUnused, extractStoragePath, uploadUserFile } from "@/lib/data/storage";
import { createArticle, fetchAnyArticle, newArticleId, previewArticle, StoryChangedError, updateArticle } from "@/lib/data/save-story";
import { isAbortError } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/hooks/use-language";
import { useStoryDraft, type DraftOffer } from "@/hooks/use-story-draft";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes";
import type { StoryKind } from "@/lib/story-draft";
import {
  emptyStory, fromLocalInput, readStory, reviveStory, storyChecklist, storyErrors, writeStory,
  type CheckItem, type FieldError, type Lang, type StoryForm, type StorySpec,
} from "./story-form";

/** Something only the author can decide (EditorQuestion). */
export type Question = "leave" | "missing" | "conflict";

type Patch<Own> = Partial<StoryForm & Own>;

export type StoryEditor<Own extends object> = {
  language: Lang;
  isAdmin: boolean;
  userId: string;
  kind: StoryKind;
  storyId: string | null;

  status: "loading" | "failed" | "ready";
  retry: () => void;
  shelves: Category[];

  form: StoryForm & Own;
  set: (patch: Patch<Own> | ((form: StoryForm & Own) => Patch<Own>)) => void;
  checklist: CheckItem[];
  /** What a save tried so far found wrong; empty until one was tried. */
  problems: FieldError[];
  /** How many saves were stopped by a problem. */
  stopped: number;
  errorFor: (field: string) => string | undefined;

  /** Sends one picture and gives back its address; null if that failed (the author was told). */
  uploadPicture: (file: File, folder?: string, named?: boolean) => Promise<string | null>;
  /** The same for anything else that ends up in the archive's storage. */
  upload: (send: () => Promise<{ publicUrl: string; storagePath: string }>, fileName?: string) => Promise<string | null>;
  uploading: boolean;
  /** Says what was just removed, with a way back. */
  offerUndo: (message: string, undo: () => void) => void;

  offer: DraftOffer | null;
  restoreOffer: () => void;
  discardOffer: () => void;
  previewId: string | null;

  question: Question | null;
  answer: (yes: boolean) => void;
  /** What saving does now: some saves put the story in front of readers. */
  action: "publish" | "schedule" | "save";
  saving: boolean;
  save: () => Promise<void>;
  leave: () => Promise<void>;
};

type Opened = {
  /** The form as it was opened: anything else is an unsaved change. */
  snapshot: string;
  files: ReadonlySet<string>;
  updatedAt: string | null;
  /** The date readers see, for the preview. */
  date: string | null;
  published: boolean;
  publishAt: string;
};

const pathsOf = (urls: string[]): string[] =>
  urls.flatMap((url) => extractStoragePath(url, "articles") ?? []);

/**
 * Everything the story editors have in common: opening a story, keeping its
 * unsaved copy, uploading, saving and leaving. The page of each kind of
 * story only draws its fields.
 *
 * Files. A picture taken off the form is not deleted there and then: the
 * saved story may still show it, and Undo may want it back. They are settled
 * in one place, at the end. A save deletes what the story had or this visit
 * uploaded and the saved form no longer uses. Leaving without saving deletes
 * what this visit uploaded, apart from what a copy kept in the browser still
 * points at. A pasted link was never uploaded here, so it is left alone, and
 * a file another story uses always stays (deleteStorageFileIfUnused).
 */
export function useStoryEditor<Own extends object>(spec: StorySpec<Own>, storyId: string | null): StoryEditor<Own> {
  const { user, isAdmin } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const userId = user?.id ?? "";
  const say = (en: string, ro: string) => (language === "en" ? en : ro);

  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [attempt, setAttempt] = useState(0);
  const [shelves, setShelves] = useState<Category[]>([]);
  const [form, setForm] = useState<StoryForm & Own>(() => emptyStory(spec));
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tried, setTried] = useState(false);
  const [stopped, setStopped] = useState(0);
  const [uploads, setUploads] = useState(0);
  const [saving, setSaving] = useState(false);

  // One id for this new story however often it is sent: see createArticle.
  const [newId] = useState(newArticleId);
  /** Paths uploaded on this visit, or by the visit whose copy was restored. */
  const uploaded = useRef(new Set<string>());
  const saved = useRef(false);
  const closed = useRef(false);
  const undoToasts = useRef<(string | number)[]>([]);

  const set = useCallback<StoryEditor<Own>["set"]>((patch) => {
    setForm((f) => ({ ...f, ...(typeof patch === "function" ? patch(f) : patch) }));
  }, []);

  // ------------------------------------------------------------- opening

  const latest = useRef({ userId, isAdmin, say, navigate, form, opened });
  latest.current = { userId, isAdmin, say, navigate, form, opened };

  useEffect(() => {
    let gone = false;
    setStatus("loading");
    const open = (story: StoryForm & Own, a: Article | null) => {
      setForm(story);
      setOpened({
        snapshot: JSON.stringify(story),
        files: new Set(pathsOf(spec.files(story))),
        updatedAt: a?.updatedAt ?? a?.createdAt ?? null,
        date: a ? publicationDate(a) : null,
        published: story.published,
        publishAt: story.publishAt,
      });
      setStatus("ready");
    };
    const turnAway = (message: string) => {
      toast.error(message);
      latest.current.navigate("/admin", { replace: true });
    };
    void (async () => {
      try {
        const [categories, a] = await Promise.all([fetchCategories(), storyId ? fetchAnyArticle(storyId) : null]);
        if (gone) return;
        const { say, isAdmin, userId } = latest.current;
        setShelves(categories);
        if (!storyId) return open(emptyStory(spec), null);
        if (!a || a.type !== spec.kind) return turnAway(say("This story was not found.", "Povestea nu a fost găsită."));
        // The database refuses these saves too; better to say so before the work than after it.
        if (!isAdmin && a.userId !== userId) return turnAway(say("You can only edit your own stories.", "Poți edita doar propriile povești."));
        if (!isAdmin && a.isPublished) return turnAway(say("This story is published, so only an editor can change it.", "Povestea este publicată, așa că doar un editor o poate modifica."));
        open(readStory(spec, a), a);
      } catch (error) {
        if (gone) return;
        // Never an empty form in its place: saving that would blank the story.
        if (!isAbortError(error)) console.error("The story could not be loaded:", error);
        setStatus("failed");
      }
    })();
    return () => { gone = true; };
  }, [spec, storyId, attempt]);

  // ------------------------------------- unsaved changes and the preview

  const ready = status === "ready" && opened !== null;
  const snapshot = JSON.stringify(form);
  // The status and the schedule count as changes too.
  const dirty = ready && snapshot !== opened.snapshot;

  const draft = useStoryDraft<StoryForm & Own>({
    userId: user?.id,
    kind: spec.kind,
    storyId,
    ready,
    form,
    snapshot,
    dirty,
    updatedAt: opened?.updatedAt ?? null,
    /** The story as readers would see it once saved. */
    buildPreview: () => {
      const at = form.published ? null : fromLocalInput(form.publishAt);
      return previewArticle(
        { ...writeStory(spec, form), isPublished: form.published, publishAt: at },
        // A scheduled story takes its time as its date; otherwise the date it has, or today's.
        { id: storyId ?? "preview", userId, createdAt: at ?? opened?.date ?? new Date().toISOString() },
      );
    },
    onRestore: (kept) => {
      const story = reviveStory(spec, kept as Record<string, unknown>);
      // Only an editor sets the status.
      if (!isAdmin) Object.assign(story, { published: opened?.published ?? false, publishAt: opened?.publishAt ?? "" });
      setForm(story);
      for (const path of pathsOf(spec.files(story))) if (!opened?.files.has(path)) uploaded.current.add(path);
    },
  });
  useUnsavedChangesWarning(dirty && !saving);

  const { flush } = draft;
  useEffect(() => {
    closed.current = false;
    const files = uploaded.current;
    const toasts = undoToasts.current;
    return () => {
      closed.current = true;
      toasts.forEach((id) => toast.dismiss(id));
      const kept = flush();
      if (saved.current) return;
      const { opened, form } = latest.current;
      const inUse = new Set([...(opened?.files ?? []), ...(kept ? pathsOf(spec.files(form)) : [])]);
      for (const path of files) if (!inUse.has(path)) void deleteStorageFileIfUnused("articles", path, storyId);
    };
  }, [flush, spec, storyId]);

  // -------------------------------------------------------------- files

  const upload: StoryEditor<Own>["upload"] = async (send, fileName) => {
    setUploads((n) => n + 1);
    try {
      const { publicUrl, storagePath } = await send();
      if (closed.current) {
        // The editor was closed while it went up: nothing will ever use it.
        void deleteStorageFileIfUnused("articles", storagePath, storyId);
        return null;
      }
      uploaded.current.add(storagePath);
      return publicUrl;
    } catch (error) {
      if (closed.current || isAbortError(error)) return null;
      console.error("Upload failed:", error);
      const message = error instanceof Error ? error.message : say("The file could not be uploaded. Please try again.", "Fișierul nu a putut fi încărcat. Încearcă din nou.");
      toast.error(fileName ? `${fileName}: ${message}` : message);
      return null;
    } finally {
      setUploads((n) => n - 1);
    }
  };

  const uploadPicture: StoryEditor<Own>["uploadPicture"] = (file, folder, named) =>
    upload(() => uploadUserFile(file, { bucket: "articles", kind: "image", userId, subfolder: folder }), named ? file.name : undefined);

  const offerUndo: StoryEditor<Own>["offerUndo"] = (message, undo) => {
    undoToasts.current.push(toast(message, { duration: 10_000, action: { label: say("Undo", "Pune la loc"), onClick: undo } }));
  };

  // ------------------------------------------------------------- saving

  const errors = storyErrors(spec, form, language, isAdmin);
  const checklist = storyChecklist(spec, form, language);

  const goesOut = isAdmin && ready && !opened.published;
  const action: StoryEditor<Own>["action"] =
    goesOut && form.published ? "publish"
    : goesOut && form.publishAt && form.publishAt !== opened.publishAt ? "schedule"
    : "save";

  const [question, setQuestion] = useState<Question | null>(null);
  const settle = useRef<(yes: boolean) => void>(() => {});
  const ask = (what: Question) => new Promise<boolean>((resolve) => {
    settle.current = resolve;
    setQuestion(what);
  });
  const answer = (yes: boolean) => {
    setQuestion(null);
    settle.current(yes);
  };

  const save = async () => {
    if (!ready || saving || uploads > 0) return;
    setTried(true);
    if (errors.length > 0) {
      setStopped((n) => n + 1);
      return;
    }
    // Asked as the story goes out, not on every later edit.
    if (action !== "save" && checklist.some((c) => !c.done) && !(await ask("missing"))) return;

    setSaving(true);
    try {
      const input = {
        ...writeStory(spec, form),
        isPublished: isAdmin && form.published,
        // A writer's save says nothing about the schedule (and the database would ignore it).
        ...(isAdmin ? { publishAt: form.published ? null : fromLocalInput(form.publishAt) } : {}),
      };
      if (storyId) {
        try {
          await updateArticle(input, storyId, opened.updatedAt);
        } catch (error) {
          // Saved somewhere else since it was opened: the author decides.
          if (!(error instanceof StoryChangedError)) throw error;
          if (!(await ask("conflict"))) return;
          await updateArticle(input, storyId);
        }
      } else {
        await createArticle(input, newId, userId);
      }
      saved.current = true;
      draft.clear();
      const done = spec.saved[language];
      toast.success(action === "publish" ? done.published : action === "schedule" ? done.scheduled : storyId ? done.changes : done.draft);
      const inUse = new Set(pathsOf(spec.files(form)));
      for (const path of new Set([...opened.files, ...uploaded.current])) {
        if (!inUse.has(path)) void deleteStorageFileIfUnused("articles", path, storyId);
      }
      navigate("/admin");
    } catch (error) {
      if (!isAbortError(error)) console.error("The story could not be saved:", error);
      toast.error(error instanceof Error ? error.message : say(
        "The story could not be saved. Check your connection and try again: your work is still here.",
        "Povestea nu a putut fi salvată. Verifică-ți conexiunea și încearcă din nou: tot ce ai scris este încă aici.",
      ));
    } finally {
      setSaving(false);
    }
  };

  const leave = async () => {
    if (dirty && !saving) {
      if (!(await ask("leave"))) return;
      draft.clear();
    }
    navigate("/admin");
  };

  return {
    language, isAdmin, userId, kind: spec.kind, storyId,
    status, retry: () => setAttempt((n) => n + 1), shelves,
    form, set, checklist,
    problems: tried ? errors : [], stopped,
    errorFor: (field) => errors.find((e) => e.field === field && (tried || e.live))?.message,
    uploadPicture, upload, uploading: uploads > 0, offerUndo,
    offer: draft.offer, restoreOffer: draft.restore, discardOffer: draft.dismiss, previewId: draft.previewId,
    question, answer, action, saving, save, leave,
  };
}
