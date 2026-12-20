import React, { useState, useRef, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Category, CHAPTER_DELIMITER, ARTICLE_LIMITS, parseChapters, ArticleSubtype, MAX_IMAGE_BYTES, asMb, MOMENT_LIMITS, type Article, type StoryMoment } from "@/lib/supabase";
import { fetchCategories, uploadUserFile, createArticle, updateArticle, fetchAnyArticle, deleteStorageFile, deleteStorageFileIfUnused, extractStoragePath, previewArticle, publicationDate, isArchiveMediaUrl, foreignMediaMessage } from "@/lib/supabase";
import { useLanguage } from "@/hooks/use-language";
import { useAuth } from "@/hooks/use-auth";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import { PublishingFields, usePublishGuard, publishAtToSave, scheduleProblem, toLocalInput, fromLocalInput, type CheckItem } from "@/components/organisms/PublishingFields";
import { useStoryDraft } from "@/hooks/use-story-draft";
import { DraftOfferBanner, EditorLoadError, PreviewLink, useSaveBar } from "@/components/organisms/StoryDraftUi";
import { FormBlock, Field } from "@/components/ui/form-field";
import { PageHead } from "@/components/layout/PageHead";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft,
  Loader2,
  Save,
  Image as ImageIcon,
  Plus,
  Trash2,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { isAbortError } from "@/lib/utils";
import { COUNTIES, LOCATION_NONE } from "@/lib/constants";
import { getArticleKindLabel } from "@/lib/article-utils";
import { PlaceTimeFields } from "@/components/organisms/PlaceTimeFields";
import { StoryNoteFields, EMPTY_NOTE, shouldSendNote, type StoryNoteDraft } from "@/components/organisms/StoryNoteFields";
import { EMPTY_PLACE_DATE, draftFromArticle, draftToPlaceDate, placeDateErrors, shouldSendPlaceDate, type PlaceDateDraft } from "@/lib/atlas/place-date";

const MIN_CHAPTERS = 1;
const MAX_CHAPTERS = 10;
// Per-chapter cap, derived so the delimiter-joined content can never exceed
// ARTICLE_LIMITS.CONTENT_MAX (which the DB enforces via a CHECK constraint).
// Joining N chapters inserts (N-1) delimiters, so reserve that headroom up
// front rather than letting MAX_CHAPTERS * 5000 + delimiters overshoot 50k.
const PER_CHAPTER_MAX = Math.floor(
  (ARTICLE_LIMITS.CONTENT_MAX - (MAX_CHAPTERS - 1) * CHAPTER_DELIMITER.length) / MAX_CHAPTERS
);

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

type MomentDraft = { when_en: string; when_ro: string; label_en: string; label_ro: string };
const EMPTY_MOMENT: MomentDraft = { when_en: '', when_ro: '', label_en: '', label_ro: '' };

/** The saved moments, one slot per chapter (most chapters have none). */
const momentsFromArticle = (article: Article, chapters: number): MomentDraft[] =>
  Array.from({ length: chapters }, (_, i) => {
    const m = article.moments?.find((x) => x.chapter === i);
    return m
      ? { when_en: m.when_en ?? '', when_ro: m.when_ro ?? '', label_en: m.label_en ?? '', label_ro: m.label_ro ?? '' }
      : EMPTY_MOMENT;
  });

/**
 * The moments to save: those with a date, for chapters that survive the
 * trailing-empty-chapter trim. Sent when the database has the column (the
 * story was read with it) or the author has written one, like the note.
 */
const momentsPayload = (drafts: MomentDraft[], chapterCount: number, supported: boolean): { moments?: StoryMoment[] | null } => {
  const list = drafts
    .slice(0, chapterCount)
    .map((m, chapter) => ({ chapter, ...m }))
    .filter((m) => m.when_en.trim() || m.when_ro.trim());
  if (!supported && list.length === 0) return {};
  return { moments: list.length ? list : null };
};

const TextStoryCreate: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const { id: editingId } = useParams<{ id?: string }>();
  const isEditing = !!editingId;

  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // A story (or the shelves) that could not be read must not open as an
  // empty form: saving that would overwrite the real story with blanks.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Set true on a successful save so the unmount cleanup doesn't delete media
  // the saved article now references.
  const savedRef = useRef(false);
  // Storage paths uploaded during THIS session — orphans if the user leaves
  // without saving. Never holds an opened article's pre-existing media.
  const sessionUploadsRef = useRef<Set<string>>(new Set());
  // Pre-existing article media the user removed/replaced this session. These
  // files are still referenced by the saved article, so deleting them
  // immediately would break the article if the user cancels — they're only
  // deleted after a successful save.
  const pendingDeletesRef = useRef<Set<string>>(new Set());
  // Serialized form state at load time; isDirty compares against it so an
  // unchanged edit page doesn't trigger the "unsaved changes" prompt.
  const initialSnapshotRef = useRef<string | null>(null);

  // Removes a file the form no longer references. Session uploads are ours
  // and unsaved, so they can be deleted right away; pre-existing article
  // media is deferred until the save commits (see pendingDeletesRef).
  const discardStoredFile = (path: string | null) => {
    if (!path) return;
    if (sessionUploadsRef.current.has(path)) {
      sessionUploadsRef.current.delete(path);
      void deleteStorageFile('articles', path);
    } else {
      pendingDeletesRef.current.add(path);
    }
  };

  const [titleEn, setTitleEn] = useState("");
  const [titleRo, setTitleRo] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [location, setLocation] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  // Tracks the in-bucket path for the cover image so we can clean it up
  // when the user replaces or clears the cover. Set both on load (from
  // an existing article) and after upload. NULL means "we don't own this
  // file" — typed URLs are left alone on replace.
  const [mediaStoragePath, setMediaStoragePath] = useState<string | null>(null);
  const [chaptersEn, setChaptersEn] = useState<string[]>([""]);
  const [chaptersRo, setChaptersRo] = useState<string[]>([""]);
  // One optional dated moment per chapter, kept in step with the chapters
  // (migration 20261102140000). Two or more draw the strip under the title.
  const [moments, setMoments] = useState<MomentDraft[]>([EMPTY_MOMENT]);
  const momentsSupportedRef = useRef(false);
  const [subtype, setSubtype] = useState<ArticleSubtype>("essay");
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [placeDate, setPlaceDate] = useState<PlaceDateDraft>(EMPTY_PLACE_DATE);
  // Whether the story was read with the place/date columns; see
  // shouldSendPlaceDate().
  const placeDateSupportedRef = useRef(false);
  const [note, setNote] = useState<StoryNoteDraft>(EMPTY_NOTE);
  const noteSupportedRef = useRef(false);
  // Publishing: a schedule (a datetime-local value, "" when there is none)
  // and what the loaded story's state was.
  const [publishAt, setPublishAt] = useState("");
  const [hadSchedule, setHadSchedule] = useState(false);
  const [wasPublished, setWasPublished] = useState(false);
  // The saved story's dates: when it was last saved (does a kept copy
  // predate that?) and the date readers see (for the preview).
  const [loadedUpdatedAt, setLoadedUpdatedAt] = useState<string | null>(null);
  const [loadedCreatedAt, setLoadedCreatedAt] = useState<string | null>(null);

  // The status and the schedule count as changes too: leaving after
  // choosing "Scheduled" and a time would otherwise lose them silently.
  const formState = { titleEn, titleRo, categoryId, location, mediaUrl, subtype, chaptersEn, chaptersRo, placeDate, note, moments, published: publishImmediately, publishAt };
  const formSnapshot = JSON.stringify(formState);
  const isDirty = initialSnapshotRef.current !== null && formSnapshot !== initialSnapshotRef.current;

  useUnsavedChangesWarning(isDirty && !isSaving);

  useSaveBar();

  // A copy of unsaved work kept in this browser, and the Preview tab.
  const draft = useStoryDraft<typeof formState>({
    userId: user?.id,
    kind: 'text',
    storyId: editingId ?? null,
    ready: !isLoading && initialSnapshotRef.current !== null,
    form: formState,
    snapshot: formSnapshot,
    dirty: isDirty,
    updatedAt: loadedUpdatedAt,
    buildPreview: () => buildPreviewArticle(),
    onRestore: (f) => applyForm(f),
  });

  // Confirm before leaving via the in-editor Back/Cancel buttons while there
  // are unsaved changes, using the site's styled dialog. (beforeunload covers
  // tab close/refresh; this covers the editor's own exits.)
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  // What a finished story has.
  const checklist: CheckItem[] = [
    { label: language === 'en' ? 'A title in English' : 'Un titlu în engleză', done: !!titleEn.trim() },
    { label: language === 'en' ? 'A title in Romanian' : 'Un titlu în română', done: !!titleRo.trim() },
    { label: language === 'en' ? 'The text in both languages' : 'Textul în ambele limbi', done: chaptersEn.some((c) => c.trim() !== "") && chaptersRo.some((c) => c.trim() !== "") },
    { label: language === 'en' ? 'A cover picture' : 'O imagine de copertă', done: !!mediaUrl },
    { label: language === 'en' ? 'A place on the map' : 'Un loc pe hartă', done: !!location || !!placeDate.coords.trim() },
  ];
  const publishGuard = usePublishGuard({
    language,
    // Asked once, as the story first goes out; not on every later edit.
    goingOut: isAdmin && !wasPublished && (publishImmediately || !!publishAt),
    scheduled: !publishImmediately && !!publishAt,
    checklist,
  });
  const leaveToDashboard = () => {
    if (isDirty && !isSaving) {
      setShowLeaveConfirm(true);
      return;
    }
    navigate('/admin');
  };

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    const loadAll = async () => {
      try {
        const cats = await fetchCategories();
        if (cancelled) return;
        setCategories(cats);
        if (editingId) {
          const article = await fetchAnyArticle(editingId);
          if (cancelled) return;
          if (!article || article.type !== 'text') {
            toast.error(language === 'en' ? 'Article not found' : 'Articol negăsit');
            navigate('/admin', { replace: true });
            return;
          }
          // Writers can only edit their own work — RLS rejects the save
          // anyway, but failing here avoids a dead-end form.
          if (!isAdmin && article.userId !== user?.id) {
            toast.error(language === 'en' ? 'You can only edit your own stories' : 'Poți edita doar propriile povești');
            navigate('/admin', { replace: true });
            return;
          }
          setTitleEn(article.titleEn || '');
          setTitleRo(article.titleRo || '');
          setCategoryId(article.categoryId || '');
          setLocation(article.location || '');
          setMediaUrl(article.mediaUrl || '');
          // Backfill storage path so replacing the cover during edit
          // actually cleans up the original file in storage.
          setMediaStoragePath(article.mediaUrl ? extractStoragePath(article.mediaUrl, 'articles') : null);
          setSubtype((article.subtype as ArticleSubtype | null) || 'essay');
          setPublishImmediately(!!article.isPublished);
          setPublishAt(article.isPublished ? "" : toLocalInput(article.publishAt));
          setHadSchedule(!!article.publishAt);
          setWasPublished(!!article.isPublished);
          setLoadedUpdatedAt(article.updatedAt ?? article.createdAt ?? null);
          setLoadedCreatedAt(publicationDate(article));
          const loadedPlaceDate = draftFromArticle(article);
          setPlaceDate(loadedPlaceDate.draft);
          placeDateSupportedRef.current = loadedPlaceDate.supported;
          const loadedNote = { en: article.noteEn ?? '', ro: article.noteRo ?? '' };
          setNote(loadedNote);
          noteSupportedRef.current = 'noteEn' in article;
          const trimTrailing = (arr: string[]): string[] => {
            const out = [...arr];
            while (out.length > 1 && !out[out.length - 1].trim()) out.pop();
            return out;
          };
          const en = trimTrailing(parseChapters(article.contentEn || ''));
          const ro = trimTrailing(parseChapters(article.contentRo || ''));
          const len = Math.max(en.length, ro.length, 1);
          while (en.length < len) en.push('');
          while (ro.length < len) ro.push('');
          setChaptersEn(en);
          setChaptersRo(ro);
          const loadedMoments = momentsFromArticle(article, len);
          setMoments(loadedMoments);
          momentsSupportedRef.current = 'moments' in article;
          initialSnapshotRef.current = JSON.stringify({
            titleEn: article.titleEn || '',
            titleRo: article.titleRo || '',
            categoryId: article.categoryId || '',
            location: article.location || '',
            mediaUrl: article.mediaUrl || '',
            subtype: (article.subtype as ArticleSubtype | null) || 'essay',
            chaptersEn: en,
            chaptersRo: ro,
            placeDate: loadedPlaceDate.draft,
            note: loadedNote,
            moments: loadedMoments,
            published: !!article.isPublished,
            publishAt: article.isPublished ? "" : toLocalInput(article.publishAt),
          });
        } else {
          initialSnapshotRef.current = JSON.stringify({
            titleEn: '', titleRo: '', categoryId: '', location: '', mediaUrl: '',
            subtype: 'essay', chaptersEn: [''], chaptersRo: [''], placeDate: EMPTY_PLACE_DATE, note: EMPTY_NOTE,
            moments: [EMPTY_MOMENT], published: false, publishAt: '',
          });
        }
      } catch (err) {
        if (!isAbortError(err)) {
          console.error("Error loading text data:", err);
          if (!cancelled) setLoadError(true);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    loadAll();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, reloadKey]);

  // Clean up files uploaded this session if the user leaves without saving.
  // savedRef gates it so a successful save (which navigates away) keeps its
  // media. Only session uploads are tracked, never pre-existing article media.
  // A copy kept for later (unsaved work, see useStoryDraft) points at them,
  // so then they stay; the storage sweep finds any that are never used.
  // (flushDraft never changes: this runs once, on leaving.)
  const flushDraft = draft.flush;
  useEffect(() => () => {
    const kept = flushDraft();
    if (savedRef.current || kept) return;
    for (const path of sessionUploadsRef.current) {
      void deleteStorageFile('articles', path);
    }
  }, [flushDraft]);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!user?.id) {
      toast.error(language === "en" ? "Not authenticated" : "Neautentificat");
      event.target.value = "";
      return;
    }
    setIsUploading(true);
    try {
      // Cleanup of the file being replaced so it doesn't orphan in the
      // bucket. Session uploads are removed right away; the article's
      // pre-existing cover is only deleted after a successful save (the
      // saved article still references it until then). Typed URLs (paste
      // box) have no tracked path and aren't ours to remove.
      const previousPath = mediaStoragePath;
      const { publicUrl, storagePath } = await uploadUserFile(file, {
        bucket: "articles",
        kind: "image",
        userId: user.id,
      });
      setMediaUrl(publicUrl);
      setMediaStoragePath(storagePath);
      sessionUploadsRef.current.add(storagePath);
      if (previousPath && previousPath !== storagePath) {
        discardStoredFile(previousPath);
      }
      toast.success(language === "en" ? "Image uploaded" : "Imagine încărcată");
    } catch (error) {
      console.error("Error uploading image:", error);
      const message = error instanceof Error ? error.message : (language === "en" ? "Error uploading image" : "Eroare la încărcarea imaginii");
      toast.error(message);
    } finally {
      setIsUploading(false);
      if (event.target) event.target.value = "";
    }
  };

  const handleRemoveCover = () => {
    discardStoredFile(mediaStoragePath);
    setMediaUrl('');
    setMediaStoragePath(null);
  };

  const updateChapter = (lang: "en" | "ro", index: number, value: string) => {
    const setter = lang === "en" ? setChaptersEn : setChaptersRo;
    setter(prev => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const addChapter = () => {
    if (chaptersEn.length >= MAX_CHAPTERS) return;
    setChaptersEn(prev => [...prev, ""]);
    setChaptersRo(prev => [...prev, ""]);
    setMoments(prev => [...prev, EMPTY_MOMENT]);
  };

  const removeChapter = (index: number) => {
    if (chaptersEn.length <= MIN_CHAPTERS) return;
    const gone = { en: chaptersEn[index] ?? '', ro: chaptersRo[index] ?? '', moment: moments[index] ?? EMPTY_MOMENT };
    setChaptersEn(prev => prev.filter((_, i) => i !== index));
    setChaptersRo(prev => prev.filter((_, i) => i !== index));
    setMoments(prev => prev.filter((_, i) => i !== index));
    // Both languages go at once, so a slip of the finger is undoable.
    const put = <T,>(list: T[], item: T): T[] => { const next = [...list]; next.splice(Math.min(index, next.length), 0, item); return next; };
    toast(language === 'en' ? `Chapter ${index + 1} removed` : `Capitolul ${index + 1} a fost eliminat`, {
      duration: 10000,
      action: {
        label: language === 'en' ? 'Undo' : 'Anulează',
        onClick: () => {
          setChaptersEn(prev => (prev.length < MAX_CHAPTERS ? put(prev, gone.en) : prev));
          setChaptersRo(prev => (prev.length < MAX_CHAPTERS ? put(prev, gone.ro) : prev));
          setMoments(prev => (prev.length < MAX_CHAPTERS ? put(prev, gone.moment) : prev));
        },
      },
    });
  };

  const updateMoment = (index: number, patch: Partial<MomentDraft>) => {
    setMoments(prev => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  };

  const validationErrors = useMemo(() => {
    const errs: { field: string; message: string }[] = [];
    if (!titleEn.trim()) errs.push({ field: "titleEn", message: language === "en" ? "English title is required" : "Titlul în engleză este obligatoriu" });
    if (!titleRo.trim()) errs.push({ field: "titleRo", message: language === "en" ? "Romanian title is required" : "Titlul în română este obligatoriu" });
    if (!categoryId) errs.push({ field: "category", message: language === "en" ? "Please choose a category" : "Alege o categorie" });
    const hasContent = chaptersEn.some(c => c.trim() !== "") || chaptersRo.some(c => c.trim() !== "");
    if (!hasContent) errs.push({ field: "content", message: language === "en" ? "Write at least one chapter" : "Scrie cel puțin un capitol" });
    if (!isArchiveMediaUrl(mediaUrl)) errs.push({ field: "mediaUrl", message: foreignMediaMessage(language) });
    moments.forEach((m, i) => {
      if ((m.label_en.trim() || m.label_ro.trim()) && !m.when_en.trim() && !m.when_ro.trim()) {
        errs.push({ field: `moment-${i}`, message: language === "en" ? `Chapter ${i + 1}: a moment needs its date (“1383”, “Today”).` : `Capitolul ${i + 1}: momentul are nevoie de o dată („1383”, „Astăzi”).` });
      }
    });
    return [...errs, ...placeDateErrors(placeDate, language)];
  }, [titleEn, titleRo, categoryId, chaptersEn, chaptersRo, mediaUrl, moments, placeDate, language]);

  const errorFor = (field: string) => validationErrors.find(e => e.field === field);

  /** What a save sends: the form, with trailing empty chapters dropped. */
  const buildPayload = () => {
    const filledEn = [...chaptersEn];
    const filledRo = [...chaptersRo];
    while (filledEn.length > 1 && !filledEn[filledEn.length - 1].trim() && !filledRo[filledRo.length - 1]?.trim()) {
      filledEn.pop();
      filledRo.pop();
    }
    return {
      type: 'text' as const,
      subtype,
      titleEn,
      titleRo,
      contentEn: filledEn.join(CHAPTER_DELIMITER),
      contentRo: filledRo.join(CHAPTER_DELIMITER),
      categoryId,
      location: location || undefined,
      mediaUrl: mediaUrl || null,
      ...(shouldSendPlaceDate(placeDate, placeDateSupportedRef.current) ? { placeDate: draftToPlaceDate(placeDate) } : {}),
      ...(shouldSendNote(note, noteSupportedRef.current) ? { note: { en: note.en, ro: note.ro } } : {}),
      ...momentsPayload(moments, filledEn.length, momentsSupportedRef.current),
    };
  };

  /** The story as readers would see it once saved: the Preview tab's page. */
  const buildPreviewArticle = (): Article => {
    const at = publishImmediately ? null : fromLocalInput(publishAt);
    return previewArticle(
      { ...buildPayload(), userId: user?.id ?? '', isPublished: publishImmediately, publishAt: at },
      // A scheduled story takes its time as its date; otherwise the date it has, or today's.
      { id: editingId ?? 'preview', createdAt: at ?? loadedCreatedAt ?? new Date().toISOString() },
    );
  };

  /** Puts a kept copy back into the form. */
  const applyForm = (f: typeof formState) => {
    setTitleEn(f.titleEn ?? '');
    setTitleRo(f.titleRo ?? '');
    setCategoryId(f.categoryId ?? '');
    setLocation(f.location ?? '');
    setMediaUrl(f.mediaUrl ?? '');
    setMediaStoragePath(f.mediaUrl ? extractStoragePath(f.mediaUrl, 'articles') : null);
    setSubtype(f.subtype ?? 'essay');
    const en = f.chaptersEn?.length ? f.chaptersEn : [''];
    const ro = f.chaptersRo?.length ? f.chaptersRo : [''];
    setChaptersEn(en);
    setChaptersRo(ro);
    setPlaceDate(f.placeDate ?? EMPTY_PLACE_DATE);
    setNote(f.note ?? EMPTY_NOTE);
    setMoments(f.moments?.length ? f.moments : en.map(() => EMPTY_MOMENT));
    if (isAdmin) {
      setPublishImmediately(!!f.published);
      setPublishAt(f.published ? '' : f.publishAt ?? '');
    }
  };

  const handleSave = async () => {
    const scheduleError = isAdmin ? scheduleProblem(publishImmediately, publishAt, language) : null;
    if (scheduleError) {
      toast.error(scheduleError);
      return;
    }
    if (!user) return;
    setShowErrors(true);
    if (validationErrors.length > 0) {
      toast.error(language === "en" ? "Please fix the highlighted fields" : "Te rugăm să corectezi câmpurile evidențiate");
      return;
    }
    setIsSaving(true);
    try {
      const payload = buildPayload();

      // publishImmediately is loaded from the article and only togglable by
      // admins, so writers pass their story's current state through — the
      // DB trigger (enforce_article_publish_rights) pins it server-side
      // regardless. Previously writer saves forced false, silently
      // unpublishing their published stories.
      if (isEditing && editingId) {
        // Only an editor schedules; a writer's save leaves the schedule alone.
        const at = isAdmin ? publishAtToSave(publishImmediately, publishAt, hadSchedule) : undefined;
        await updateArticle({ ...payload, id: editingId, isPublished: publishImmediately, ...(at !== undefined ? { publishAt: at } : {}) });
        toast.success(language === "en" ? "Story updated!" : "Povestea a fost actualizată!");
      } else {
        const at = isAdmin ? publishAtToSave(publishImmediately, publishAt, false) : undefined;
        await createArticle({ ...payload, userId: user.id, isPublished: isAdmin && publishImmediately, ...(at !== undefined ? { publishAt: at } : {}) });
        toast.success(language === "en" ? "Story created!" : "Povestea a fost creată!");
      }
      savedRef.current = true;
      draft.clear();
      // The save committed — the article no longer references media the
      // user removed/replaced this session, so it's safe to delete now.
      for (const path of pendingDeletesRef.current) {
        void deleteStorageFileIfUnused('articles', path, editingId);
      }
      pendingDeletesRef.current.clear();
      navigate("/admin");
    } catch (error) {
      if (!isAbortError(error)) console.error("Error saving text story:", error);
      const message = error instanceof Error ? error.message : (language === "en" ? "Error saving story" : "Eroare la salvarea poveștii");
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  // Editor routes have no <title> otherwise (the static index.html fallback
  // is stripped at boot). noindex mirrors robots.txt's /admin block.
  const pageHead = (
    <PageHead
      title={isEditing
        ? (language === 'en' ? 'Edit story' : 'Editează povestea')
        : (language === 'en' ? 'Write a story' : 'Scrie o poveste')}
      description={language === 'en' ? 'Editorial dashboard — story editor.' : 'Panou editorial — editor de povești.'}
      language={language}
    >
      <meta name="robots" content="noindex, nofollow" />
    </PageHead>
  );

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        {pageHead}
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: 'var(--gold)' }} />
      </div>
    );
  }

  if (loadError) {
    return (
      <>
        {pageHead}
        <EditorLoadError
          language={language}
          onRetry={() => { setIsLoading(true); setReloadKey((k) => k + 1); }}
          onBack={() => navigate('/admin')}
        />
      </>
    );
  }

  return (
    <div className="screen-anim pb-32">
      {pageHead}
      {publishGuard.dialog}
      <UnsavedChangesDialog
        open={showLeaveConfirm}
        onOpenChange={setShowLeaveConfirm}
        onConfirm={() => { draft.clear(); navigate('/admin'); }}
        language={language}
      />
      {/* Page hero */}
      <section style={{ padding: '60px 0 32px', borderBottom: '1px solid var(--line-soft)' }}>
        <div className="ed-container">
          <button
            onClick={leaveToDashboard}
            className="flex items-center gap-2 mb-6 min-h-[32px] transition-colors hover:text-gold cursor-pointer"
            style={{ color: 'var(--text-dim)', background: 'transparent', border: 0, fontFamily: 'var(--ui)', fontSize: 14 }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {language === 'en' ? 'Back to dashboard' : 'Înapoi la panou'}
          </button>
          <div className="eyebrow mb-3">
            {/* Names the format the story will be published as — the same
                label readers see on its card. */}
            {isEditing
              ? `${language === 'en' ? 'Editing' : 'Editare'} · ${getArticleKindLabel({ type: 'text', subtype }, language)}`
              : `${language === 'en' ? 'New entry' : 'Intrare nouă'} · ${getArticleKindLabel({ type: 'text', subtype }, language)}`}
          </div>
          <h1 className="font-display font-medium m-0" style={{ fontSize: 'clamp(48px, 7vw, 96px)', lineHeight: 0.95, letterSpacing: '-0.01em', color: 'var(--parchment)' }}>
            {isEditing
              ? (language === 'en' ? 'Edit story.' : 'Editează povestea.')
              : (language === 'en' ? 'Write a story.' : 'Scrie o poveste.')}
          </h1>
          <p className="mt-5 max-w-[640px]" style={{ fontSize: 17, color: 'var(--text-dim)', lineHeight: 1.55 }}>
            {language === 'en'
              ? 'Up to ten chapters, in two languages. With more than one chapter, each opens under a Roman numeral; an essay’s first chapter also opens with a drop cap.'
              : 'Până la zece capitole, în două limbi. Când sunt mai multe capitole, fiecare începe cu o cifră romană; primul capitol al unui eseu începe și cu o literă inițială.'}
          </p>
        </div>
      </section>

      <DraftOfferBanner offer={draft.offer} language={language} onRestore={draft.restore} onDiscard={draft.dismiss} />

      {/* Validation summary */}
      {showErrors && validationErrors.length > 0 && (
        <section style={{ padding: '20px 0 0' }}>
          <div className="ed-container">
            <div
              role="alert"
              aria-live="polite"
              className="flex items-start gap-3 p-5"
              style={{ border: '1px solid var(--oxblood-2)', background: 'rgba(168,60,60,0.08)' }}
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--oxblood-2)' }} />
              <div>
                <p className="font-display italic m-0 mb-2" style={{ fontSize: 18, color: 'var(--danger)' }}>
                  {language === 'en'
                    ? `Please fix ${validationErrors.length} ${validationErrors.length === 1 ? 'issue' : 'issues'}.`
                    : `Te rugăm să corectezi ${validationErrors.length} ${validationErrors.length === 1 ? 'problemă' : 'probleme'}.`}
                </p>
                <ul className="m-0 pl-5" style={{ color: 'var(--text-dim)', fontSize: 14, lineHeight: 1.7 }}>
                  {validationErrors.map(e => <li key={e.field}>{e.message}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      <section style={{ padding: '40px 0 60px' }} className="ed-form">
        <div className="ed-container">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-10 items-start">
            {/* LEFT — meta */}
            <div className="flex flex-col gap-7 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1 lg:-m-1">
              <FormBlock title={language === 'en' ? 'Story details' : 'Detalii poveste'}>
                <Field label={language === 'en' ? 'Title (English)' : 'Titlu (Engleză)'} required error={showErrors ? errorFor('titleEn')?.message : undefined}>
                  <input
                    type="text"
                    value={titleEn}
                    onChange={(e) => setTitleEn(e.target.value)}
                    placeholder={language === 'en' ? 'Enter title in English' : 'Introdu titlul în engleză'}
                    maxLength={ARTICLE_LIMITS.TITLE_MAX}
                    style={showErrors && errorFor('titleEn') ? { borderColor: 'var(--oxblood-2)' } : undefined}
                  />
                </Field>
                <Field label={language === 'en' ? 'Title (Romanian)' : 'Titlu (Română)'} required error={showErrors ? errorFor('titleRo')?.message : undefined}>
                  <input
                    type="text"
                    value={titleRo}
                    onChange={(e) => setTitleRo(e.target.value)}
                    placeholder={language === 'en' ? 'Enter title in Romanian' : 'Introdu titlul în română'}
                    maxLength={ARTICLE_LIMITS.TITLE_MAX}
                    style={showErrors && errorFor('titleRo') ? { borderColor: 'var(--oxblood-2)' } : undefined}
                  />
                </Field>
                <Field label={language === 'en' ? 'Category' : 'Categorie'} required error={showErrors ? errorFor('category')?.message : undefined}>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger className="rounded-xl border-line bg-[color:var(--ink-2)]" style={showErrors && errorFor('category') ? { borderColor: 'var(--oxblood-2)' } : undefined}>
                      <SelectValue placeholder={language === 'en' ? 'Select a category' : 'Selectează o categorie'} />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map(cat => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {language === 'en' ? cat.nameEn : cat.nameRo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={t('location.label')}>
                  <Select
                    value={location || LOCATION_NONE}
                    onValueChange={(v) => setLocation(v === LOCATION_NONE ? "" : v)}
                  >
                    <SelectTrigger className="rounded-xl border-line bg-[color:var(--ink-2)]">
                      <SelectValue placeholder={t('location.select')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={LOCATION_NONE}>
                        {language === 'en' ? '— None —' : '— Niciuna —'}
                      </SelectItem>
                      {COUNTIES.map(county => (
                        <SelectItem key={county} value={county}>{county}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={language === 'en' ? 'Format' : 'Format'}>
                  <Select value={subtype} onValueChange={(v) => setSubtype(v as ArticleSubtype)}>
                    <SelectTrigger className="rounded-xl border-line bg-[color:var(--ink-2)]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="essay">{language === 'en' ? 'Essay' : 'Eseu'}</SelectItem>
                      <SelectItem value="poetry">{language === 'en' ? 'Poem' : 'Poem'}</SelectItem>
                      <SelectItem value="short_story">{language === 'en' ? 'Short story' : 'Povestire'}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="font-ui text-[12px] mt-1.5" style={{ color: 'var(--text-mute)' }}>
                    {subtype === 'poetry'
                      ? (language === 'en' ? 'Line breaks are preserved; no drop cap.' : 'Pauzele de rând sunt păstrate; fără literă inițială.')
                      : subtype === 'short_story'
                        ? (language === 'en' ? 'Prose layout without a drop cap.' : 'Aspect de proză, fără literă inițială.')
                        : (language === 'en' ? 'Essay layout with a drop cap on the first chapter.' : 'Aspect de eseu, cu literă inițială în primul capitol.')}
                  </p>
                </Field>
              </FormBlock>

              <FormBlock title={language === 'en' ? 'Lead image' : 'Imagine principală'}>
                {mediaUrl ? (
                  <div className="ph relative" data-tone="warm" style={{ aspectRatio: '4/3' }}>
                    <img src={mediaUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={handleRemoveCover}
                      className="absolute top-2 right-2 grid w-8 h-8 place-items-center rounded-full transition-colors"
                      style={{ background: 'var(--overlay-dark)', border: '1px solid var(--oxblood-2)', color: 'var(--danger)' }}
                      aria-label={language === 'en' ? 'Remove cover image' : 'Elimină imaginea'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="w-full flex flex-col items-center justify-center gap-3 py-12 cursor-pointer transition-colors"
                    style={{
                      border: '2px dashed var(--line)',
                      background: isUploading ? 'rgba(201,169,110,0.05)' : 'transparent',
                      color: 'var(--text-dim)',
                      aspectRatio: '4/3',
                    }}
                  >
                    {isUploading ? (
                      <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--gold)' }} />
                    ) : (
                      <>
                        <ImageIcon className="w-6 h-6" style={{ color: 'var(--gold)' }} />
                        <span className="font-ui text-[13px]">
                          {language === 'en' ? 'Upload cover' : 'Încarcă coperta'}
                        </span>
                        <span className="font-ui text-[10px]" style={{ color: 'var(--text-mute)' }}>
                          JPG · PNG · WebP · {asMb(MAX_IMAGE_BYTES)} MB
                        </span>
                      </>
                    )}
                  </button>
                )}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleImageUpload}
                  accept="image/*"
                  className="hidden"
                />
                <Field
                  label={language === 'en' ? 'Or paste the link of an uploaded image' : 'Sau lipește linkul unei imagini încărcate'}
                  error={showErrors || !isArchiveMediaUrl(mediaUrl) ? errorFor('mediaUrl')?.message : undefined}
                >
                  <input
                    type="url"
                    placeholder="https://..."
                    value={mediaUrl}
                    onChange={(e) => {
                      // Manual URL paste means the user is taking ownership of
                      // a URL we didn't upload. Forget any tracked storage
                      // path so we don't accidentally delete an unrelated
                      // file later.
                      setMediaUrl(e.target.value);
                      setMediaStoragePath(null);
                    }}
                    maxLength={ARTICLE_LIMITS.MEDIA_URL_MAX}
                  />
                </Field>
              </FormBlock>

              <PublishingFields
                language={language}
                isAdmin={isAdmin}
                published={publishImmediately}
                onPublished={setPublishImmediately}
                publishAt={publishAt}
                onPublishAt={setPublishAt}
                checklist={checklist}
              />
            </div>

            {/* RIGHT — chapters */}
            <div className="flex flex-col gap-6">
              <div className="flex items-end justify-between">
                <div>
                  <div className="eyebrow mb-2">{language === 'en' ? 'Chapters' : 'Capitole'}</div>
                  <h2 className="font-display m-0" style={{ fontSize: 32, lineHeight: 1.1, color: 'var(--parchment)' }}>
                    {chaptersEn.length} / {MAX_CHAPTERS}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={addChapter}
                  disabled={chaptersEn.length >= MAX_CHAPTERS}
                  className="btn-ed btn-ed-ghost"
                  style={{ opacity: chaptersEn.length >= MAX_CHAPTERS ? 0.4 : 1 }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {language === 'en' ? 'Add chapter' : 'Adaugă capitol'}
                </button>
              </div>

              {showErrors && errorFor('content') && (
                <p className="font-ui text-[13px]" style={{ color: 'var(--danger)' }}>
                  {errorFor('content')?.message}
                </p>
              )}

              <div className="flex flex-col gap-6">
                {chaptersEn.map((_, index) => (
                  <div
                    key={index}
                    className="p-6 flex flex-col gap-4"
                    style={{ border: '1px solid var(--line-soft)', background: 'var(--paper)', borderRadius: 18 }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-baseline gap-3">
                        <span
                          className="font-display italic"
                          style={{ color: 'var(--gold)', fontSize: 28, lineHeight: 1, fontStyle: 'italic' }}
                        >
                          {ROMAN[index]}.
                        </span>
                        <span className="eyebrow">
                          {language === 'en' ? `Chapter ${index + 1}` : `Capitolul ${index + 1}`}
                        </span>
                        {/* Only essays get a drop cap (see EditorialArticle's
                            ChapterBlock), so only an essay's editor says so. */}
                        {index === 0 && subtype === 'essay' && (
                          <span className="font-ui text-[12px]" style={{ color: 'var(--text-mute)' }}>
                            · {language === 'en' ? 'Drop cap' : 'Literă inițială'}
                          </span>
                        )}
                      </div>
                      {chaptersEn.length > MIN_CHAPTERS && (
                        <button
                          type="button"
                          onClick={() => removeChapter(index)}
                          className="grid w-8 h-8 place-items-center rounded-full transition-colors"
                          style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--text-mute)' }}
                          aria-label={language === 'en' ? `Remove chapter ${index + 1}` : `Elimină capitolul ${index + 1}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Field label={language === 'en' ? 'English' : 'Engleză'} compact>
                        <textarea
                          rows={8}
                          value={chaptersEn[index]}
                          onChange={(e) => updateChapter('en', index, e.target.value)}
                          placeholder={language === 'en' ? 'Write this chapter in English. Start a paragraph with > to make it a pull quote. A first line “# A title” names the chapter.' : 'Scrie acest capitol în engleză. Începe un paragraf cu > pentru un citat scos în evidență. Un prim rând „# Un titlu” denumește capitolul.'}
                          maxLength={PER_CHAPTER_MAX}
                          style={{ resize: 'vertical', fontFamily: 'var(--serif)', fontSize: 15, lineHeight: 1.65 }}
                        />
                        <p className="font-ui text-[12px] mt-1.5" style={{ color: 'var(--text-mute)' }}>
                          {chaptersEn[index]?.length || 0} / {PER_CHAPTER_MAX}
                        </p>
                      </Field>
                      <Field label={language === 'en' ? 'Romanian' : 'Română'} compact>
                        <textarea
                          rows={8}
                          value={chaptersRo[index]}
                          onChange={(e) => updateChapter('ro', index, e.target.value)}
                          placeholder={language === 'en' ? 'Write this chapter in Romanian. A first line “# Un titlu” names it.' : 'Scrie acest capitol în română. Un prim rând „# Un titlu” îl denumește.'}
                          maxLength={PER_CHAPTER_MAX}
                          style={{ resize: 'vertical', fontFamily: 'var(--serif)', fontSize: 15, lineHeight: 1.65 }}
                        />
                        <p className="font-ui text-[12px] mt-1.5" style={{ color: 'var(--text-mute)' }}>
                          {chaptersRo[index]?.length || 0} / {PER_CHAPTER_MAX}
                        </p>
                      </Field>
                    </div>
                    <div className="flex flex-col gap-2.5 pt-1" style={{ borderTop: '1px dashed var(--line-soft)' }}>
                      <p className="font-ui text-[13px] font-semibold m-0 pt-3">
                        {language === 'en' ? 'Moment on the timeline (optional)' : 'Moment pe linia timpului (opțional)'}
                      </p>
                      {index === 0 && (
                        <p className="m-0" style={{ fontSize: 14, color: 'var(--text-mute)', lineHeight: 1.5 }}>
                          {language === 'en'
                            ? 'Give two or more chapters a date and a few words, and the story opens with a small timeline that links to them: 1383 · The first stones.'
                            : 'Dă unui număr de cel puțin două capitole o dată și câteva cuvinte, iar povestea se deschide cu o mică linie a timpului spre ele: 1383 · Primele pietre.'}
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={language === 'en' ? 'When (English)' : 'Când (engleză)'} compact>
                          <input type="text" value={moments[index]?.when_en ?? ''} onChange={(e) => updateMoment(index, { when_en: e.target.value })} placeholder="1383" maxLength={MOMENT_LIMITS.WHEN_MAX} />
                        </Field>
                        <Field label={language === 'en' ? 'When (Romanian)' : 'Când (română)'} compact>
                          <input type="text" value={moments[index]?.when_ro ?? ''} onChange={(e) => updateMoment(index, { when_ro: e.target.value })} placeholder={moments[index]?.when_en || '1383'} maxLength={MOMENT_LIMITS.WHEN_MAX} />
                        </Field>
                        <Field label={language === 'en' ? 'In a few words (English)' : 'În câteva cuvinte (engleză)'} compact>
                          <input type="text" value={moments[index]?.label_en ?? ''} onChange={(e) => updateMoment(index, { label_en: e.target.value })} placeholder="The first stones" maxLength={MOMENT_LIMITS.LABEL_MAX} />
                        </Field>
                        <Field label={language === 'en' ? 'In a few words (Romanian)' : 'În câteva cuvinte (română)'} compact>
                          <input type="text" value={moments[index]?.label_ro ?? ''} onChange={(e) => updateMoment(index, { label_ro: e.target.value })} placeholder="Primele pietre" maxLength={MOMENT_LIMITS.LABEL_MAX} />
                        </Field>
                      </div>
                      {showErrors && errorFor(`moment-${index}`) && (
                        <p className="sb-error m-0">{errorFor(`moment-${index}`)?.message}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <p className="font-ui text-[13px]" style={{ color: 'var(--text-mute)' }}>
                {language === 'en'
                  ? `Up to ${MAX_CHAPTERS} chapters. Empty trailing chapters are removed automatically on save.`
                  : `Până la ${MAX_CHAPTERS} capitole. Capitolele goale de la final sunt eliminate automat la salvare.`}
              </p>

              <PlaceTimeFields
                value={placeDate}
                onChange={setPlaceDate}
                county={location}
                onCountyChange={setLocation}
                errorFor={(field) => (showErrors ? errorFor(field)?.message : undefined)}
                language={language}
              />

              <StoryNoteFields value={note} onChange={setNote} language={language} />
            </div>
          </div>
        </div>
      </section>

      {/* Sticky save bar. Its vertical padding is inline: .ed-container's own padding shorthand outranks py-4. */}
      <div
        className="fixed bottom-0 left-0 right-0 z-30"
        style={{
          borderTop: '1px solid var(--line)',
          background: 'var(--overlay-nav)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        <div className="ed-container flex items-center justify-end gap-3" style={{ paddingTop: 12, paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>
          <PreviewLink kind="text" storyId={editingId ?? null} language={language} />
          <button
            onClick={leaveToDashboard}
            disabled={isSaving}
            className="font-ui text-[13px] cursor-pointer transition-colors hover:text-gold"
            style={{ background: 'transparent', border: 0, color: 'var(--text-dim)', padding: '10px 18px' }}
          >
            {language === 'en' ? 'Cancel' : 'Anulează'}
          </button>
          <button
            onClick={() => publishGuard.guard(handleSave)}
            disabled={isSaving || isUploading}
            className="btn-ed"
            style={{ opacity: isSaving || isUploading ? 0.5 : 1 }}
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {language === 'en' ? 'Saving…' : 'Se salvează…'}
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                {isEditing
                  ? (language === 'en' ? 'Save changes' : 'Salvează modificările')
                  : (isAdmin && !publishImmediately && publishAt
                      ? (language === 'en' ? 'Schedule story' : 'Programează povestea')
                      : isAdmin && publishImmediately
                      ? (language === 'en' ? 'Publish story' : 'Publică povestea')
                      : (language === 'en' ? 'Save as draft' : 'Salvează ca ciornă'))}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TextStoryCreate;
