import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/hooks/use-language";
import { NOTE_DRAFT_PREFIX } from "@/lib/story-draft";
import type { Comment } from "@/lib/data/story";
import { fetchComments, fetchCommentsThroughPage, postComment, deleteComment, updateComment, fetchMyFlags, flagNote } from "@/lib/data/notes";
import { isAbortError, resting } from "@/lib/utils";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { countLabel } from "@/lib/article-utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { NOTE_MAX, ReaderNote } from "@/components/organisms/ReaderNote";

interface Props {
  articleId: string;
}

export const ArticleComments: React.FC<Props> = ({ articleId }) => {
  const { user, login } = useAuth();
  const { language } = useLanguage();

  const [comments, setComments] = useState<Comment[]>([]);
  const [commentsTotal, setCommentsTotal] = useState(0);
  const [commentsPage, setCommentsPage] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // "No notes yet" is only true once the list has actually arrived.
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [newComment, setNewComment] = useState("");
  // A half-written note survives the page reloading, which switching language
  // does. Kept per reader and per story, in this tab only (sessionStorage),
  // and dropped once the note is posted or the reader signs out.
  const draftKey = user?.id ? `${NOTE_DRAFT_PREFIX}${user.id}:${articleId}` : null;
  useEffect(() => {
    if (!draftKey) return;
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (saved) setNewComment((current) => current || saved);
    } catch { /* storage blocked: no draft kept */ }
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey) return;
    try {
      if (newComment) sessionStorage.setItem(draftKey, newComment);
      else sessionStorage.removeItem(draftKey);
    } catch { /* storage blocked */ }
  }, [draftKey, newComment]);
  const [isPosting, setIsPosting] = useState(false);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  // One mis-tap on the trash icon used to delete permanently — route the
  // action through a confirmation dialog instead.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Notes this reader has flagged for the editors (migration 20261110120000).
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());

  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const focusAfter = useFocusAfter(sectionRef);
  const mountedRef = useRef(true);
  const currentArticleIdRef = useRef(articleId);
  // Read language via a ref inside the load effect so toggling locale
  // doesn't refetch the comment list. The only thing language affects
  // here is the error-message copy, which is set at error time.
  const languageRef = useRef(language);
  useEffect(() => { languageRef.current = language; }, [language]);
  const COOLDOWN_KEY = `rostory_last_comment_${articleId}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentArticleIdRef.current = articleId;
    let cancelled = false;
    setLoadError(null);
    setLoaded(false);

    fetchComments(articleId, 0)
      .then((data) => {
        if (cancelled || currentArticleIdRef.current !== articleId) return;
        setComments(data.comments);
        setCommentsTotal(data.total);
        setCommentsPage(0);
        setLoaded(true);
      })
      .catch((error) => {
        if (cancelled || isAbortError(error)) return;
        console.error("Error loading comments:", error);
        setLoadError(
          languageRef.current === "en"
            ? "The notes could not be loaded."
            : "Notele nu au putut fi încărcate."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [articleId, reloadKey]);

  /**
   * Refreshes the comment list after a post or a delete.
   *
   * Keeps every page the reader had already loaded rather than collapsing
   * back to page 0 — someone who had paged through three batches lost them
   * all as soon as they replied to anything. Fetched as one widened range
   * so this stays a single round-trip no matter how deep they had paged.
   */
  const reloadComments = async (): Promise<boolean> => {
    try {
      const data = await fetchCommentsThroughPage(articleId, commentsPage + 1);
      if (!mountedRef.current || currentArticleIdRef.current !== articleId) return false;
      setComments(data.comments);
      setCommentsTotal(data.total);
      setLoadError(null);
      return true;
    } catch (error) {
      if (!isAbortError(error)) console.error("Error refreshing comments:", error);
      return false;
    }
  };

  const loadMore = async () => {
    if (isLoadingMore || comments.length >= commentsTotal) return;
    setIsLoadingMore(true);
    try {
      const nextPage = commentsPage + 1;
      const data = await fetchComments(articleId, nextPage);
      if (!mountedRef.current || currentArticleIdRef.current !== articleId) return;
      // The new notes come before the button: the keyboard goes to the first of them.
      if (data.comments[0]) focusAfter(`[data-note="${data.comments[0].id}"]`);
      setComments((prev) => [...prev, ...data.comments]);
      setCommentsTotal(data.total);
      setCommentsPage(nextPage);
    } catch (error) {
      if (!isAbortError(error)) {
        console.error("Error loading more comments:", error);
        toast.error(
          language === "en"
            ? "Could not load more notes"
            : "Nu s-au putut încărca mai multe note"
        );
      }
    } finally {
      if (mountedRef.current) setIsLoadingMore(false);
    }
  };

  const handlePost = async () => {
    if (!user) {
      toast.error(
        language === "en"
          ? "Sign in to leave a note"
          : "Intră în cont ca să lași o notă"
      );
      login();
      return;
    }
    const trimmed = newComment.trim();
    if (!trimmed) return;
    // The cooldown is a client-side courtesy — the real limit is the RLS
    // CHECK (private.comment_count_last_minute < 5). Reading localStorage
    // throws a SecurityError where site data is blocked, and this read sits
    // outside the try below: uncaught, it rejected handlePost before the
    // comment was ever sent, with no toast and no post. Treat unavailable
    // storage as "no recent comment" and let the database do the limiting.
    const now = Date.now();
    const cooldownMs = 10_000;
    let last = 0;
    try {
      last = parseInt(localStorage.getItem(COOLDOWN_KEY) || "0", 10) || 0;
    } catch {
      // Storage unavailable — skip the local cooldown.
    }
    if (now - last < cooldownMs) {
      const secsLeft = Math.ceil((cooldownMs - (now - last)) / 1000);
      toast.error(
        language === "en"
          ? `Please wait ${secsLeft}s before posting again`
          : `Așteaptă ${secsLeft}s înainte de a posta din nou`
      );
      return;
    }

    setIsPosting(true);
    try {
      const result = await postComment({
        articleId,
        userId: user.id,
        content: trimmed,
      });
      if (result === "refused") {
        toast.error(
          language === "en"
            ? "Your note was not accepted. If you've left several in the last minute, wait a moment and try again."
            : "Nota nu a fost acceptată. Dacă ai lăsat mai multe în ultimul minut, așteaptă puțin și încearcă din nou."
        );
      } else if (result === "ok") {
        // Inside the try, so an unguarded throw here would be caught below and
        // reported as "Failed to post comment" — for a comment that had just
        // been posted successfully, while skipping the reset and the reload.
        // The reader would see a failure and post again, duplicating it.
        try {
          localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
        } catch {
          // Storage unavailable — the cooldown is best-effort, the post stands.
        }
        setNewComment("");
        // On to the note itself, the newest first; or back to the box if the
        // list could not be read again just now.
        focusAfter(await reloadComments() ? "[data-note]" : "textarea");
        toast.success(language === "en" ? "Your note is posted" : "Nota ta a fost publicată");
      } else {
        toast.error(
          language === "en"
            ? "Your note could not be posted. Try again."
            : "Nota nu a putut fi publicată. Încearcă din nou."
        );
      }
    } catch {
      toast.error(
        language === "en"
          ? "Your note could not be posted. Try again."
          : "Nota nu a putut fi publicată. Încearcă din nou."
      );
    } finally {
      if (mountedRef.current) setIsPosting(false);
    }
  };

  // Which of the notes on show this reader has already flagged. Keyed on the
  // ids so "load more" picks up the new page's.
  const noteIds = comments.map((c) => c.id).join(",");
  useEffect(() => {
    if (!user?.id || !noteIds) { setFlaggedIds(new Set()); return; }
    let cancelled = false;
    fetchMyFlags(noteIds.split(",")).then((ids) => { if (!cancelled) setFlaggedIds(ids); });
    return () => { cancelled = true; };
  }, [user?.id, noteIds]);

  // A reader asks the editors to look at a note. It stays where it is; the
  // editors decide (the desk's Comments section).
  const handleFlag = async (commentId: string) => {
    if (!user || flaggedIds.has(commentId)) return;
    const flagged = await flagNote(commentId);
    if (!flagged) {
      toast.error(language === "en" ? "The note could not be flagged. Try again." : "Nota nu a putut fi semnalată. Încearcă din nou.");
      return;
    }
    setFlaggedIds((prev) => new Set(prev).add(commentId));
    toast.success(language === "en" ? "Thank you. The editors will take a look." : "Mulțumim. Editorii vor arunca o privire.");
  };

  const handleDelete = async (commentId: string) => {
    if (!user) return;
    setIsDeleting(commentId);
    try {
      const success = await deleteComment(commentId, user.id);
      if (success) {
        // Gone from the page even if the list can't be read again just now.
        if (!await reloadComments() && mountedRef.current) {
          setComments((prev) => prev.filter((c) => c.id !== commentId));
          setCommentsTotal((n) => Math.max(0, n - 1));
        }
        // Its delete button went with it: carry on from the list's heading.
        headingRef.current?.focus();
        toast.success(language === "en" ? "Your note is deleted" : "Nota ta a fost ștearsă");
      } else {
        toast.error(
          language === "en"
            ? "The note could not be deleted. Try again."
            : "Nota nu a putut fi ștearsă. Încearcă din nou."
        );
      }
    } catch {
      toast.error(
        language === "en"
          ? "The note could not be deleted. Try again."
          : "Nota nu a putut fi ștearsă. Încearcă din nou."
      );
    } finally {
      if (mountedRef.current) setIsDeleting(null);
    }
  };

  const saveEdit = async (commentId: string, content: string): Promise<boolean> => {
    if (!user) return false;
    const saved = await updateComment(commentId, user.id, content).catch(() => false);
    if (!mountedRef.current) return saved;
    if (saved) {
      setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, content } : c)));
      toast.success(language === "en" ? "Your note is updated" : "Nota ta a fost actualizată");
    } else {
      toast.error(language === "en" ? "The note could not be updated. Try again." : "Nota nu a putut fi actualizată. Încearcă din nou.");
    }
    return saved;
  };

  const en = language === "en";
  const composeId = `note-${articleId}`;

  return (
    <section ref={sectionRef} aria-labelledby={`${composeId}-h`} className="no-print" style={{ maxWidth: 680 }}>
        <div className="flex flex-col">
          <h2 id={`${composeId}-h`} ref={headingRef} tabIndex={-1} className="rs-display" style={{ margin: "0 0 6px", fontSize: 36, lineHeight: 1.1, letterSpacing: 0, outline: "none" }}>
            {en ? "Notes from readers" : "Note de la cititori"}
          </h2>
          <p className="m-0" style={{ marginBottom: 24, fontFamily: "var(--ui)", fontSize: 13, color: "var(--text-mute)" }}>
            {!loaded
              ? (loadError ? "" : "\u00a0")
              : commentsTotal === 0
                ? (en ? "No notes yet — leave the first." : "Nicio notă încă — lasă prima.")
                : countLabel(commentsTotal, "note", language)}
          </p>

          {/* Compose */}
          {user ? (
            <div className="grid gap-2.5" style={{ marginBottom: 28 }}>
              <label htmlFor={composeId} style={{ fontFamily: "var(--ui)", fontSize: 13, fontWeight: 600, color: "var(--text-dim)" }}>
                {en ? "Leave a note for the next reader" : "Lasă o notă pentru următorul cititor"}
              </label>
              <textarea
                id={composeId}
                className="sb-input"
                placeholder={en ? "A memory, a detail we missed, a question…" : "O amintire, un detaliu care ne-a scăpat, o întrebare…"}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                style={{ minHeight: 110, borderRadius: 14, background: "var(--ink-2)", fontSize: 17, lineHeight: 1.55 }}
                maxLength={NOTE_MAX}
              />
              <div className="flex flex-wrap items-center justify-between gap-3.5">
                <p className="m-0" style={{ fontFamily: "var(--ui)", fontSize: 12, color: "var(--text-mute)" }}>
                  {en ? "Signed in as " : "Autentificat ca "}{user.displayName || user.email}
                  {en ? " · notes are public" : " · notele sunt publice"}
                  {" · "}{newComment.length}/{NOTE_MAX}
                </p>
                <button type="button" className="rs-btn" style={{ minHeight: 44 }} {...resting(isPosting || !newComment.trim(), handlePost)}>
                  {isPosting ? (en ? "Leaving it…" : "Se lasă…") : (en ? "Post the note" : "Publică nota")}
                  <Send className="w-[15px] h-[15px]" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3" style={{ padding: "18px 20px", marginBottom: 28, border: "1px dashed var(--gold-deep)", borderRadius: 16 }}>
              <p className="font-display italic m-0" style={{ fontSize: 20, color: "var(--parchment)" }}>
                {en ? "Sign in to leave a note." : "Intră în cont ca să lași o notă."}
              </p>
              <button type="button" onClick={login} className="rs-btn rs-btn-ghost" style={{ minHeight: 42, borderColor: "var(--gold)", color: "var(--gold)" }}>
                {en ? "Sign in" : "Autentificare"}
              </button>
            </div>
          )}

          {/* The notes */}
          <div className="flex flex-col">
            {loadError && (
              <p role="alert" className="font-display italic text-center py-4 m-0" style={{ color: "var(--danger)" }}>
                {loadError}{" "}
                <button
                  type="button"
                  onClick={() => setReloadKey((k) => k + 1)}
                  className="underline"
                  style={{ color: "var(--gold)", fontStyle: "normal", fontFamily: "var(--ui)", fontSize: 14, minHeight: 36 }}
                >
                  {en ? "Try again" : "Încearcă din nou"}
                </button>
              </p>
            )}
            {comments.map((comment) => (
              <ReaderNote
                key={comment.id}
                note={comment}
                language={language}
                isOwn={user?.id === comment.userId}
                canFlag={!!user && user.id !== comment.userId}
                flagged={flaggedIds.has(comment.id)}
                deleting={isDeleting === comment.id}
                onSave={(text) => saveEdit(comment.id, text)}
                onDelete={() => setConfirmDeleteId(comment.id)}
                onFlag={() => void handleFlag(comment.id)}
              />
            ))}

            {comments.length > 0 && comments.length < commentsTotal && (
              <div className="flex justify-start pt-4">
                <button type="button" {...resting(isLoadingMore, () => { void loadMore(); })} className="rs-btn rs-btn-ghost" style={{ minHeight: 44 }}>
                  {isLoadingMore
                    ? (en ? "Loading…" : "Se încarcă…")
                    : en
                      ? `Read more notes (${commentsTotal - comments.length} more)`
                      : `Citește mai multe note (încă ${commentsTotal - comments.length})`}
                </button>
              </div>
            )}
          </div>

          <AlertDialog
            open={confirmDeleteId !== null}
            onOpenChange={(open) => { if (!open) setConfirmDeleteId(null); }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {language === "en" ? "Delete this note?" : "Ștergi această notă?"}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {language === "en"
                    ? "It is removed for good, and can't be brought back."
                    : "Este eliminată definitiv și nu mai poate fi recuperată."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>
                  {language === "en" ? "Cancel" : "Anulează"}
                </AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => {
                    const id = confirmDeleteId;
                    setConfirmDeleteId(null);
                    if (id) void handleDelete(id);
                  }}
                >
                  {language === "en" ? "Delete" : "Șterge"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
    </section>
  );
};
