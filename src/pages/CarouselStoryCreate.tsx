import React, { useState, useRef, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Category, MediaCaption } from "@/lib/supabase";
import { fetchCategories, uploadUserFile, createArticle, updateArticle, deleteStorageFile, deleteStorageFileIfUnused, fetchAnyArticle, extractStoragePath, ARTICLE_LIMITS, previewArticle, publicationDate, isArchiveMediaUrl, foreignMediaMessage, type Article } from "@/lib/supabase";

type GalleryItem = { id: string; url: string; storagePath: string | null };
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
import { ArrowLeft, Loader2, Save, X, Plus, ArrowUp, ArrowDown, Star, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { isAbortError } from "@/lib/utils";
import { COUNTIES, LOCATION_NONE } from "@/lib/constants";
import { countLabel } from "@/lib/article-utils";
import { PlaceTimeFields } from "@/components/organisms/PlaceTimeFields";
import { StoryNoteFields, EMPTY_NOTE, shouldSendNote, type StoryNoteDraft } from "@/components/organisms/StoryNoteFields";
import { EMPTY_PLACE_DATE, draftFromArticle, draftToPlaceDate, placeDateErrors, shouldSendPlaceDate, type PlaceDateDraft } from "@/lib/atlas/place-date";

const CarouselStoryCreate: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const { id: editingId } = useParams<{ id?: string }>();
  const isEditing = !!editingId;

  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // A story that could not be read must not open as an empty form: saving
  // that would overwrite the real story with blanks.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);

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

  // Form states
  const [titleEn, setTitleEn] = useState("");
  const [titleRo, setTitleRo] = useState("");
  const [descriptionEn, setDescriptionEn] = useState("");
  const [descriptionRo, setDescriptionRo] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [location, setLocation] = useState("");
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [mediaCaptions, setMediaCaptions] = useState<MediaCaption[]>([]);
  const [posterUrl, setPosterUrl] = useState("");
  const [posterStoragePath, setPosterStoragePath] = useState<string | null>(null);
  const isFull = items.length >= ARTICLE_LIMITS.MEDIA_URLS_MAX;
  const [placeDate, setPlaceDate] = useState<PlaceDateDraft>(EMPTY_PLACE_DATE);
  // Whether the story was read with the place/date columns; see
  // shouldSendPlaceDate().
  const placeDateSupportedRef = useRef(false);
  const [note, setNote] = useState<StoryNoteDraft>(EMPTY_NOTE);
  const noteSupportedRef = useRef(false);
  const [showPlaceErrors, setShowPlaceErrors] = useState(false);
  const placeErrors = placeDateErrors(placeDate, language);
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
  const formState = { titleEn, titleRo, descriptionEn, descriptionRo, categoryId, location, posterUrl, items: items.map(i => i.url), mediaCaptions, placeDate, note, published: isPublished, publishAt };
  const formSnapshot = JSON.stringify(formState);
  const isDirty = initialSnapshotRef.current !== null && formSnapshot !== initialSnapshotRef.current;

  useUnsavedChangesWarning(isDirty && !isSaving);

  useSaveBar();

  // A copy of unsaved work kept in this browser, and the Preview tab.
  const draft = useStoryDraft<typeof formState>({
    userId: user?.id,
    kind: 'carousel',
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
    { label: language === 'en' ? 'An opening line in both languages' : 'Un rând de început în ambele limbi', done: !!descriptionEn.trim() && !!descriptionRo.trim() },
    { label: language === 'en' ? 'A caption for every frame, in both languages' : 'O legendă pentru fiecare cadru, în ambele limbi', done: items.length > 0 && items.every((_, i) => !!mediaCaptions[i]?.en?.trim() && !!mediaCaptions[i]?.ro?.trim()) },
    { label: language === 'en' ? 'A place on the map' : 'Un loc pe hartă', done: !!location || !!placeDate.coords.trim() },
  ];
  const publishGuard = usePublishGuard({
    language,
    // Asked once, as the story first goes out; not on every later edit.
    goingOut: isAdmin && !wasPublished && (isPublished || !!publishAt),
    scheduled: !isPublished && !!publishAt,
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
        const [cats] = await Promise.all([fetchCategories()]);
        if (cancelled) return;
        setCategories(cats);
        if (editingId) {
          const article = await fetchAnyArticle(editingId);
          if (cancelled) return;
          if (!article || article.type !== 'carousel') {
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
          setDescriptionEn(article.contentEn || '');
          setDescriptionRo(article.contentRo || '');
          setCategoryId(article.categoryId || '');
          setLocation(article.location || '');
          setIsPublished(!!article.isPublished);
          setPublishAt(article.isPublished ? "" : toLocalInput(article.publishAt));
          setHadSchedule(!!article.publishAt);
          setWasPublished(!!article.isPublished);
          setLoadedUpdatedAt(article.updatedAt ?? article.createdAt ?? null);
          setLoadedCreatedAt(publicationDate(article));
          setPosterUrl(article.posterUrl || '');
          setPosterStoragePath(article.posterUrl ? extractStoragePath(article.posterUrl, 'articles') : null);
          const urls = article.mediaUrls || (article.mediaUrl ? [article.mediaUrl] : []);
          // Backfill storage paths so removing a pre-existing image during
          // edit actually cleans up the file in storage instead of orphaning it.
          setItems(urls.map(url => ({
            id: crypto.randomUUID(),
            url,
            storagePath: extractStoragePath(url, 'articles'),
          })));
          const loadedCaptions = article.mediaCaptions && article.mediaCaptions.length === urls.length
            ? article.mediaCaptions
            : urls.map(() => ({ en: '', ro: '' }));
          setMediaCaptions(loadedCaptions);
          const loadedPlaceDate = draftFromArticle(article);
          setPlaceDate(loadedPlaceDate.draft);
          placeDateSupportedRef.current = loadedPlaceDate.supported;
          const loadedNote = { en: article.noteEn ?? '', ro: article.noteRo ?? '' };
          setNote(loadedNote);
          noteSupportedRef.current = 'noteEn' in article;
          initialSnapshotRef.current = JSON.stringify({
            titleEn: article.titleEn || '',
            titleRo: article.titleRo || '',
            descriptionEn: article.contentEn || '',
            descriptionRo: article.contentRo || '',
            categoryId: article.categoryId || '',
            location: article.location || '',
            posterUrl: article.posterUrl || '',
            items: urls,
            mediaCaptions: loadedCaptions,
            placeDate: loadedPlaceDate.draft,
            note: loadedNote,
            published: !!article.isPublished,
            publishAt: article.isPublished ? "" : toLocalInput(article.publishAt),
          });
        } else {
          initialSnapshotRef.current = JSON.stringify({
            titleEn: '', titleRo: '', descriptionEn: '', descriptionRo: '',
            categoryId: '', location: '', posterUrl: '', items: [], mediaCaptions: [], placeDate: EMPTY_PLACE_DATE, note: EMPTY_NOTE,
            published: false, publishAt: '',
          });
        }
      } catch (err) {
        if (!isAbortError(err)) {
          console.error('Error loading carousel data:', err);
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
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;
    if (!user?.id) {
      toast.error(language === 'en' ? "Not authenticated" : "Neautentificat");
      event.target.value = "";
      return;
    }
    const room = ARTICLE_LIMITS.MEDIA_URLS_MAX - items.length;
    if (room <= 0) {
      toast.error(language === 'en'
        ? `Gallery limit reached (max ${ARTICLE_LIMITS.MEDIA_URLS_MAX} images).`
        : `Limita galeriei atinsă (maxim ${ARTICLE_LIMITS.MEDIA_URLS_MAX} imagini).`);
      event.target.value = "";
      return;
    }
    // Several pictures can be picked at once; they go up one after another
    // and keep the order they were chosen in.
    const batch = files.slice(0, room);
    if (batch.length < files.length) {
      toast.info(language === 'en'
        ? `Only ${batch.length} of ${files.length} fit — the gallery holds ${ARTICLE_LIMITS.MEDIA_URLS_MAX} images.`
        : `Doar ${batch.length} din ${files.length} încap — galeria are loc pentru ${ARTICLE_LIMITS.MEDIA_URLS_MAX} imagini.`);
    }
    setIsUploading(true);
    let uploaded = 0;
    try {
      for (const file of batch) {
        try {
          const { publicUrl, storagePath } = await uploadUserFile(file, {
            bucket: 'articles',
            kind: 'image',
            userId: user.id,
            subfolder: 'carousels',
          });
          setItems(prev => [...prev, { id: crypto.randomUUID(), url: publicUrl, storagePath }]);
          setMediaCaptions(prev => [...prev, { en: "", ro: "" }]);
          sessionUploadsRef.current.add(storagePath);
          uploaded += 1;
        } catch (error) {
          console.error("Error uploading image:", error);
          const message = error instanceof Error ? error.message : (language === 'en' ? "Error uploading image" : "Eroare la încărcarea imaginii");
          toast.error(batch.length > 1 ? `${file.name}: ${message}` : message);
        }
      }
      if (uploaded > 0) {
        toast.success(uploaded === 1
          ? (language === 'en' ? "Image uploaded" : "Imagine încărcată")
          : (language === 'en' ? `${uploaded} images uploaded` : `${uploaded} imagini încărcate`));
      }
    } finally {
      setIsUploading(false);
      if (event.target) event.target.value = "";
    }
  };

  const handlePosterUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!user?.id) {
      toast.error(language === 'en' ? "Not authenticated" : "Neautentificat");
      event.target.value = "";
      return;
    }
    setIsUploading(true);
    try {
      const previousPosterPath = posterStoragePath;
      const { publicUrl, storagePath } = await uploadUserFile(file, {
        bucket: 'articles',
        kind: 'image',
        userId: user.id,
        subfolder: 'stories/posters',
      });
      // Discard the replaced poster only after the new upload succeeded.
      if (previousPosterPath !== storagePath) {
        discardStoredFile(previousPosterPath);
      }
      setPosterUrl(publicUrl);
      setPosterStoragePath(storagePath);
      sessionUploadsRef.current.add(storagePath);
      toast.success(language === 'en' ? "Poster uploaded" : "Poster încărcat");
    } catch (error) {
      console.error("Error uploading poster:", error);
      const message = error instanceof Error ? error.message : (language === 'en' ? "Error uploading poster" : "Eroare la încărcarea posterului");
      toast.error(message);
    } finally {
      setIsUploading(false);
      if (event.target) event.target.value = "";
    }
  };

  const removePoster = () => {
    discardStoredFile(posterStoragePath);
    setPosterUrl('');
    setPosterStoragePath(null);
  };

  const removeImage = (index: number) => {
    const removed = items[index];
    setItems(prev => prev.filter((_, i) => i !== index));
    setMediaCaptions(prev => prev.filter((_, i) => i !== index));
    discardStoredFile(removed?.storagePath ?? null);
  };

  const moveImage = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    setItems(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setMediaCaptions(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const updateCaption = (index: number, lang: "en" | "ro", value: string) => {
    if (index < 0 || index >= items.length) return;
    setMediaCaptions(prev => {
      if (index >= prev.length) {
        const next = prev.slice();
        while (next.length <= index) next.push({ en: "", ro: "" });
        next[index] = { ...next[index], [lang]: value };
        return next;
      }
      const next = prev.slice();
      next[index] = { ...next[index], [lang]: value };
      return next;
    });
  };

  /** What a save sends: the frames in order, with their captions if any were written. */
  const buildPayload = () => {
    const mediaUrls = items.map(i => i.url);
    const hasAnyCaption = mediaCaptions.some(c => c?.en?.trim() || c?.ro?.trim());
    return {
      type: 'carousel' as const,
      titleEn,
      titleRo,
      contentEn: descriptionEn,
      contentRo: descriptionRo,
      categoryId,
      location: location || undefined,
      mediaUrl: mediaUrls[0],
      mediaUrls,
      mediaCaptions: hasAnyCaption ? mediaCaptions : undefined,
      posterUrl: posterUrl || null,
      ...(shouldSendPlaceDate(placeDate, placeDateSupportedRef.current) ? { placeDate: draftToPlaceDate(placeDate) } : {}),
      ...(shouldSendNote(note, noteSupportedRef.current) ? { note: { en: note.en, ro: note.ro } } : {}),
    };
  };

  /** The visual essay as readers would see it once saved: the Preview tab's page. */
  const buildPreviewArticle = (): Article => {
    const at = isPublished ? null : fromLocalInput(publishAt);
    return previewArticle(
      { ...buildPayload(), userId: user?.id ?? '', isPublished, publishAt: at },
      // A scheduled story takes its time as its date; otherwise the date it has, or today's.
      { id: editingId ?? 'preview', createdAt: at ?? loadedCreatedAt ?? new Date().toISOString() },
    );
  };

  /** Puts a kept copy back into the form. */
  const applyForm = (f: typeof formState) => {
    setTitleEn(f.titleEn ?? '');
    setTitleRo(f.titleRo ?? '');
    setDescriptionEn(f.descriptionEn ?? '');
    setDescriptionRo(f.descriptionRo ?? '');
    setCategoryId(f.categoryId ?? '');
    setLocation(f.location ?? '');
    setPosterUrl(f.posterUrl ?? '');
    setPosterStoragePath(f.posterUrl ? extractStoragePath(f.posterUrl, 'articles') : null);
    const urls = f.items ?? [];
    setItems(urls.map((url) => ({ id: crypto.randomUUID(), url, storagePath: extractStoragePath(url, 'articles') })));
    setMediaCaptions(f.mediaCaptions?.length === urls.length ? f.mediaCaptions : urls.map(() => ({ en: '', ro: '' })));
    setPlaceDate(f.placeDate ?? EMPTY_PLACE_DATE);
    setNote(f.note ?? EMPTY_NOTE);
    if (isAdmin) {
      setIsPublished(!!f.published);
      setPublishAt(f.published ? '' : f.publishAt ?? '');
    }
  };

  const handleSave = async () => {
    const scheduleError = isAdmin ? scheduleProblem(isPublished, publishAt, language) : null;
    if (scheduleError) {
      toast.error(scheduleError);
      return;
    }
    if (!titleEn || !titleRo || !categoryId || items.length === 0 || !user) {
      const missing: string[] = [];
      if (!titleEn) missing.push(language === 'en' ? 'English title' : 'titlul în engleză');
      if (!titleRo) missing.push(language === 'en' ? 'Romanian title' : 'titlul în română');
      if (!categoryId) missing.push(language === 'en' ? 'shelf' : 'raftul');
      if (items.length === 0) missing.push(language === 'en' ? 'at least one image' : 'cel puțin o imagine');
      toast.error(language === 'en'
        ? `Still needed: ${missing.join(', ')}.`
        : `Mai lipsește: ${missing.join(', ')}.`);
      return;
    }
    if (!isArchiveMediaUrl(posterUrl) || items.some((i) => !isArchiveMediaUrl(i.url))) {
      toast.error(foreignMediaMessage(language));
      return;
    }
    if (placeErrors.length) {
      setShowPlaceErrors(true);
      toast.error(placeErrors[0].message);
      return;
    }
    setIsSaving(true);
    try {
      const payload = buildPayload();

      // The visibility checkbox is admin-only; writers pass their story's
      // loaded state through and the DB trigger
      // (enforce_article_publish_rights) pins it server-side regardless.
      if (isEditing && editingId) {
        // Only an editor schedules; a writer's save leaves the schedule alone.
        const at = isAdmin ? publishAtToSave(isPublished, publishAt, hadSchedule) : undefined;
        await updateArticle({ ...payload, id: editingId, isPublished: isPublished, ...(at !== undefined ? { publishAt: at } : {}) });
        toast.success(language === 'en' ? "Visual essay updated!" : "Eseul a fost actualizat!");
      } else {
        const at = isAdmin ? publishAtToSave(isPublished, publishAt, false) : undefined;
        await createArticle({ ...payload, userId: user.id, isPublished: isAdmin && isPublished, ...(at !== undefined ? { publishAt: at } : {}) });
        toast.success(language === 'en' ? "Visual essay created!" : "Eseul a fost creat!");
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
      console.error("Error saving carousel story:", error);
      const message = error instanceof Error ? error.message : (language === 'en' ? "Error saving story" : "Eroare la salvarea poveștii");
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
        ? (language === 'en' ? 'Edit visual essay' : 'Editează eseul vizual')
        : (language === 'en' ? 'Build a visual essay' : 'Construiește un eseu vizual')}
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

  const captionsFilled = mediaCaptions.filter(c => c?.en?.trim() || c?.ro?.trim()).length;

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
            {isEditing
              ? (language === 'en' ? 'Editing · Visual essay' : 'Editare · Eseu vizual')
              : (language === 'en' ? 'New entry · Visual essay' : 'Intrare nouă · Eseu vizual')}
          </div>
          <h1 className="font-display font-medium m-0" style={{ fontSize: 'clamp(48px, 7vw, 96px)', lineHeight: 0.95, letterSpacing: '-0.01em', color: 'var(--parchment)' }}>
            {isEditing
              ? (language === 'en' ? 'Edit visual essay.' : 'Editează eseul vizual.')
              : (language === 'en' ? 'Build a visual essay.' : 'Construiește un eseu vizual.')}
          </h1>
          <p className="mt-5 max-w-[640px]" style={{ fontSize: 17, color: 'var(--text-dim)', lineHeight: 1.55 }}>
            {language === 'en'
              ? 'Order your frames as a sequence. Each image gets a caption shown beneath it on the page.'
              : 'Ordonează cadrele ca o secvență. Fiecare imagine primește o legendă afișată sub ea în pagină.'}
          </p>
        </div>
      </section>

      <DraftOfferBanner offer={draft.offer} language={language} onRestore={draft.restore} onDiscard={draft.dismiss} />

      <section style={{ padding: '40px 0 60px' }} className="ed-form">
        <div className="ed-container">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-10 items-start">
            {/* LEFT — meta */}
            <div className="flex flex-col gap-7 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1 lg:-m-1">
              <FormBlock title={language === 'en' ? 'Story details' : 'Detalii poveste'}>
                <Field label={language === 'en' ? 'Title (English)' : 'Titlu (Engleză)'} required>
                  <input
                    type="text"
                    value={titleEn}
                    onChange={(e) => setTitleEn(e.target.value)}
                    placeholder={language === 'en' ? 'Enter title in English' : 'Introdu titlul în engleză'}
                    maxLength={ARTICLE_LIMITS.TITLE_MAX}
                  />
                </Field>
                <Field label={language === 'en' ? 'Title (Romanian)' : 'Titlu (Română)'} required>
                  <input
                    type="text"
                    value={titleRo}
                    onChange={(e) => setTitleRo(e.target.value)}
                    placeholder={language === 'en' ? 'Enter title in Romanian' : 'Introdu titlul în română'}
                    maxLength={ARTICLE_LIMITS.TITLE_MAX}
                  />
                </Field>
                <Field label={language === 'en' ? 'Category' : 'Categorie'} required>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger className="rounded-xl border-line bg-[color:var(--ink-2)]">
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
              </FormBlock>

              <PublishingFields
                language={language}
                isAdmin={isAdmin}
                published={isPublished}
                onPublished={setIsPublished}
                publishAt={publishAt}
                onPublishAt={setPublishAt}
                checklist={checklist}
              />

              <FormBlock title={language === 'en' ? 'Description (dek)' : 'Descriere (subtitlu)'}>
                <p className="font-ui text-[13px] mb-2" style={{ color: 'var(--text-mute)' }}>
                  {language === 'en' ? 'Used as the lead paragraph above the photos.' : 'Folosit ca paragraf principal deasupra fotografiilor.'}
                </p>
                <Field label={language === 'en' ? 'English' : 'Engleză'}>
                  <textarea
                    value={descriptionEn}
                    onChange={(e) => setDescriptionEn(e.target.value)}
                    placeholder={language === 'en' ? 'What is this gallery about?' : 'Despre ce este această galerie?'}
                    rows={4}
                    maxLength={ARTICLE_LIMITS.CONTENT_MAX}
                    style={{ resize: 'vertical' }}
                  />
                </Field>
                <Field label={language === 'en' ? 'Romanian' : 'Română'}>
                  <textarea
                    value={descriptionRo}
                    onChange={(e) => setDescriptionRo(e.target.value)}
                    placeholder={language === 'en' ? 'What is this gallery about?' : 'Despre ce este această galerie?'}
                    rows={4}
                    maxLength={ARTICLE_LIMITS.CONTENT_MAX}
                    style={{ resize: 'vertical' }}
                  />
                </Field>
              </FormBlock>
            </div>

            {/* RIGHT — frames */}
            <div className="flex flex-col gap-6">
              {/* Poster (cover) — shown as the article thumbnail in listings and
                  as the hero on the article page. Optional: falls back to the
                  first frame for older essays without a dedicated poster. */}
              <FormBlock title={language === 'en' ? 'Poster (cover)' : 'Poster (copertă)'}>
                <p className="font-ui text-[13px] mb-2" style={{ color: 'var(--text-mute)' }}>
                  {language === 'en'
                    ? 'Used as the article thumbnail and hero image — does not appear in the gallery itself. Falls back to the first frame if left empty.'
                    : 'Folosită ca miniatură și ca imagine principală a articolului — nu apare în galerie. Dacă rămâne goală, se folosește primul cadru.'}
                </p>

                {posterUrl && (
                  <div className="ph relative mb-3" data-tone="warm" style={{ aspectRatio: '16/9' }}>
                    <img src={posterUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={removePoster}
                      className="absolute top-2 right-2 grid w-8 h-8 place-items-center rounded-full"
                      style={{ background: 'var(--overlay-dark)', border: '1px solid var(--oxblood-2)', color: 'var(--danger)' }}
                      aria-label={language === 'en' ? 'Remove poster' : 'Elimină posterul'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <Field
                  label={language === 'en' ? 'Or the link of an uploaded poster' : 'Sau linkul unui poster încărcat'}
                  error={isArchiveMediaUrl(posterUrl) ? undefined : foreignMediaMessage(language)}
                >
                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="https://..."
                      value={posterUrl}
                      onChange={(e) => {
                        // Manual URL paste means the user is taking ownership
                        // of a URL we didn't upload. Forget any tracked
                        // storage path so we don't delete an unrelated file
                        // later (mirrors the cover-URL field in TextStoryCreate).
                        setPosterUrl(e.target.value);
                        setPosterStoragePath(null);
                      }}
                      style={{ flex: 1 }}
                    />
                    <input
                      type="file"
                      ref={posterInputRef}
                      onChange={handlePosterUpload}
                      accept="image/*"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => posterInputRef.current?.click()}
                      disabled={isUploading}
                      className="grid w-12 h-12 place-items-center rounded-xl cursor-pointer transition-colors hover:text-gold shrink-0"
                      style={{ border: '1px solid var(--line)', background: 'var(--ink-2)', color: 'var(--text)' }}
                      title={language === 'en' ? 'Upload poster' : 'Încarcă poster'}
                    >
                      {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>
              </FormBlock>

              <div className="flex items-end justify-between mb-1">
                <div>
                  <div className="eyebrow mb-2">{language === 'en' ? 'Frames' : 'Cadre'}</div>
                  <h2 className="font-display m-0" style={{ fontSize: 32, lineHeight: 1.1, color: 'var(--parchment)' }}>
                    {items.length === 0
                      ? (language === 'en' ? 'Add your first image.' : 'Adaugă prima imagine.')
                      : `${countLabel(items.length, 'frame', language)}.`}
                  </h2>
                </div>
                {items.length > 0 && (
                  <div className="font-ui text-[13px] text-right" style={{ color: 'var(--text-mute)' }}>
                    <div><span style={{ color: 'var(--gold)' }}>{captionsFilled}</span> / {items.length}</div>
                    <div style={{ marginTop: 2 }}>{language === 'en' ? 'with caption' : 'cu legendă'}</div>
                  </div>
                )}
              </div>

              <input
                type="file"
                ref={imageInputRef}
                onChange={handleImageUpload}
                accept="image/*"
                multiple
                className="hidden"
              />

              {/* Frame list — image LEFT, captions RIGHT */}
              <div className="flex flex-col gap-4">
                {items.map((item, index) => {
                  const isFirst = index === 0;
                  const isLast = index === items.length - 1;
                  const caption = mediaCaptions[index] ?? { en: '', ro: '' };
                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-5 p-4"
                      style={{ border: '1px solid var(--line-soft)', background: 'var(--paper)', borderRadius: 18 }}
                    >
                      {/* Image + index + reorder controls */}
                      <div className="relative">
                        <div className="ph relative overflow-hidden" data-tone="warm" style={{ aspectRatio: '1/1' }}>
                          <img
                            src={item.url}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover"
                            loading="lazy"
                          />
                          <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                            <span
                              className="font-ui text-[10px]"
                              style={{
                                background: 'var(--overlay-dark)',
                                color: 'var(--gold)',
                                padding: '3px 8px',
                                border: '1px solid var(--gold)',
                              }}
                            >
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            {isFirst && !posterUrl && (
                              <span
                                className="font-ui text-[9px] flex items-center gap-1"
                                style={{
                                  background: 'var(--gold)',
                                  color: 'var(--ink)',
                                  padding: '3px 8px',
                                }}
                              >
                                <Star className="w-2.5 h-2.5 fill-current" />
                                {language === 'en' ? 'Cover' : 'Copertă'}
                              </span>
                            )}
                          </div>
                        </div>
                        {/* Reorder rail */}
                        <div className="flex items-center justify-between mt-2 gap-1">
                          <button
                            type="button"
                            onClick={() => moveImage(index, index - 1)}
                            disabled={isFirst}
                            aria-label={language === 'en' ? 'Move earlier' : 'Mută mai devreme'}
                            className="grid w-7 h-7 place-items-center rounded-full transition-colors disabled:opacity-30 disabled:cursor-not-allowed hover:text-gold"
                            style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--text)' }}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveImage(index, index + 1)}
                            disabled={isLast}
                            aria-label={language === 'en' ? 'Move later' : 'Mută mai târziu'}
                            className="grid w-7 h-7 place-items-center rounded-full transition-colors disabled:opacity-30 disabled:cursor-not-allowed hover:text-gold"
                            style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--text)' }}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          {!isFirst && (
                            <button
                              type="button"
                              onClick={() => moveImage(index, 0)}
                              aria-label={language === 'en' ? 'Set as cover' : 'Setează copertă'}
                              className="grid w-7 h-7 place-items-center rounded-full transition-colors hover:text-gold"
                              style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--text)' }}
                            >
                              <Star className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeImage(index)}
                            aria-label={language === 'en' ? 'Remove' : 'Elimină'}
                            className="grid w-7 h-7 place-items-center rounded-full transition-colors"
                            style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--danger)' }}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Caption inputs — placed beside the image so the user
                          fills them while the frame is still in view. */}
                      <div className="flex flex-col gap-3 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="eyebrow">
                            {language === 'en' ? `Caption · Frame ${index + 1}` : `Legendă · Cadru ${index + 1}`}
                          </span>
                          <span className="font-ui text-[12px]" style={{ color: 'var(--text-mute)' }}>
                            {language === 'en' ? 'Optional' : 'Opțional'}
                          </span>
                        </div>
                        <Field label={language === 'en' ? 'English caption' : 'Legendă engleză'} compact>
                          <textarea
                            placeholder={language === 'en' ? 'Shown beneath this image on the article page…' : 'Afișată sub această imagine în pagina articolului…'}
                            value={caption.en}
                            onChange={(e) => updateCaption(index, 'en', e.target.value)}
                            maxLength={ARTICLE_LIMITS.MEDIA_CAPTION_MAX}
                            rows={3}
                            style={{ resize: 'vertical' }}
                          />
                          <div className="font-ui text-[10px] mt-1 text-right" style={{ color: 'var(--text-mute)' }}>
                            {caption.en.length}/{ARTICLE_LIMITS.MEDIA_CAPTION_MAX}
                          </div>
                        </Field>
                        <Field label={language === 'en' ? 'Romanian caption' : 'Legendă română'} compact>
                          <textarea
                            placeholder={language === 'en' ? 'Aceeași legendă, în română…' : 'Aceeași legendă, în română…'}
                            value={caption.ro}
                            onChange={(e) => updateCaption(index, 'ro', e.target.value)}
                            maxLength={ARTICLE_LIMITS.MEDIA_CAPTION_MAX}
                            rows={3}
                            style={{ resize: 'vertical' }}
                          />
                          <div className="font-ui text-[10px] mt-1 text-right" style={{ color: 'var(--text-mute)' }}>
                            {caption.ro.length}/{ARTICLE_LIMITS.MEDIA_CAPTION_MAX}
                          </div>
                        </Field>
                      </div>
                    </div>
                  );
                })}

                {!isFull && (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isUploading}
                    className="w-full flex flex-col items-center justify-center gap-3 py-12 cursor-pointer transition-colors"
                    style={{
                      border: '2px dashed var(--line)',
                      background: isUploading ? 'rgba(201,169,110,0.05)' : 'transparent',
                      color: 'var(--text-dim)',
                    }}
                  >
                    {isUploading ? (
                      <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--gold)' }} />
                    ) : (
                      <>
                        <Plus className="w-6 h-6" style={{ color: 'var(--gold)' }} />
                        <span className="font-ui text-[13px]">
                          {language === 'en' ? `Add image (${items.length}/${ARTICLE_LIMITS.MEDIA_URLS_MAX})` : `Adaugă imagine (${items.length}/${ARTICLE_LIMITS.MEDIA_URLS_MAX})`}
                        </span>
                      </>
                    )}
                  </button>
                )}

                {isFull && (
                  <p className="font-ui text-[13px]" style={{ color: 'var(--danger)' }}>
                    {language === 'en'
                      ? `Gallery limit reached (max ${ARTICLE_LIMITS.MEDIA_URLS_MAX}). Remove an image to add another.`
                      : `Limita galeriei atinsă (maxim ${ARTICLE_LIMITS.MEDIA_URLS_MAX}). Elimină o imagine pentru a mai adăuga.`}
                  </p>
                )}
              </div>

              <PlaceTimeFields
                value={placeDate}
                onChange={setPlaceDate}
                county={location}
                onCountyChange={setLocation}
                errorFor={(field) => (showPlaceErrors ? placeErrors.find((e) => e.field === field)?.message : undefined)}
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
          <PreviewLink kind="carousel" storyId={editingId ?? null} language={language} />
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
            disabled={isSaving || isUploading || items.length === 0}
            className="btn-ed"
            style={{ opacity: isSaving || isUploading || items.length === 0 ? 0.5 : 1 }}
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
                  : (isAdmin && !isPublished && publishAt
                      ? (language === 'en' ? 'Schedule visual essay' : 'Programează eseul')
                      : isAdmin && isPublished
                      ? (language === 'en' ? 'Publish visual essay' : 'Publică eseul')
                      : (language === 'en' ? 'Save as draft' : 'Salvează ca ciornă'))}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CarouselStoryCreate;
