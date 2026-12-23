import React, { useEffect, useRef, useState } from "react";
import { Check, Flag, Pencil, Trash2, X } from "lucide-react";
import type { Comment } from "@/lib/data/story";
import { formatArticleDate } from "@/lib/article-utils";
import { resting } from "@/lib/utils";

/** The longest note the database takes (comments_content_length). */
export const NOTE_MAX = 2000;

// With a mouse the actions wait until the note is pointed at; focus-within
// keeps them in sight while the keyboard is on them.
const ACTIONS = "flex items-center [@media(hover:hover)]:md:opacity-0 [@media(hover:hover)]:md:group-hover:opacity-100 [@media(hover:hover)]:md:focus-within:opacity-100 transition-opacity";

const Action = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>((props, ref) => (
  <button
    ref={ref}
    type="button"
    className="grid place-items-center w-8 h-8 [@media(pointer:coarse)]:w-10 [@media(pointer:coarse)]:h-10 rounded-full transition-colors aria-disabled:opacity-50 aria-disabled:cursor-default hover:text-gold"
    style={{ color: "var(--text-mute)" }}
    {...props}
  />
));
Action.displayName = "Action";

const small: React.CSSProperties = { fontFamily: "var(--ui)", fontSize: 12, color: "var(--text-mute)" };

/**
 * One reader's note. Its writer can edit or delete it; anyone else signed in
 * can flag it for the editors, and it stays where it is while they decide.
 */
export const ReaderNote: React.FC<{
  note: Comment;
  language: "en" | "ro";
  isOwn: boolean;
  canFlag: boolean;
  flagged: boolean;
  deleting: boolean;
  /** Resolves to whether it was saved; the words stay in the box if not. */
  onSave: (text: string) => Promise<boolean>;
  onDelete: () => void;
  onFlag: () => void;
}> = ({ note, language, isOwn, canFlag, flagged, deleting, onSave, onDelete, onFlag }) => {
  const en = language === "en";
  // The words being edited; null while the note is only being read.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const editing = draft !== null;

  // Editing swaps the note for a box and back again: the keyboard follows,
  // into the box and then back to the button that opened it.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) {
      const box = boxRef.current;
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    } else if (wasEditing.current) {
      editRef.current?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);

  const save = async () => {
    const text = draft?.trim();
    if (!text) return;
    setSaving(true);
    const saved = await onSave(text);
    setSaving(false);
    if (saved) setDraft(null);
  };

  const name = note.userDisplayName?.trim() || (en ? "Anonymous" : "Anonim");

  return (
    <article data-note={note.id} tabIndex={-1} className="group flex items-start gap-3.5" style={{ padding: "18px 0", borderTop: "1px solid var(--line-soft)" }}>
      <div
        className="grid place-items-center font-display italic shrink-0"
        style={{ width: 40, height: 48, borderRadius: "50% 50% 9px 9px / 36% 36% 9px 9px", border: "1px solid var(--line)", background: "var(--paper)", color: "var(--gold)", fontSize: 19 }}
        aria-hidden="true"
      >
        {name.charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between flex-wrap gap-x-2" style={{ minHeight: 32 }}>
          <span className="[overflow-wrap:anywhere]" style={{ fontFamily: "var(--ui)", fontSize: 13, fontWeight: 700, color: "var(--parchment)" }}>
            {name}
            {note.byStaff && (
              <span className="sb-tag" style={{ marginLeft: 8, padding: "2px 9px", fontSize: 11, background: "transparent", color: "var(--gold)" }}>
                {en ? "The RoStory" : "Echipa The RoStory"}
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {isOwn && !editing && (
              <div className={ACTIONS}>
                <Action ref={editRef} onClick={() => setDraft(note.content)} aria-label={en ? "Edit your note" : "Editează-ți nota"}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </Action>
                <Action {...resting(deleting, onDelete)} aria-label={en ? "Delete your note" : "Șterge-ți nota"}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Action>
              </div>
            )}
            {canFlag && (flagged ? (
              <span style={{ ...small, fontWeight: 600 }}>{en ? "Flagged" : "Semnalată"}</span>
            ) : (
              <div className={ACTIONS}>
                <Action
                  onClick={onFlag}
                  aria-label={en ? `Flag ${name}'s note for the editors` : `Semnalează editorilor nota lui ${name}`}
                  title={en ? "Flag for the editors" : "Semnalează editorilor"}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                </Action>
              </div>
            ))}
            <span style={{ ...small, fontWeight: 500 }}>{formatArticleDate(note.createdAt, language, "short")}</span>
          </div>
        </div>
        {note.hiddenAt && (
          <p className="m-0 mt-1.5" style={{ ...small, fontWeight: 600, color: "var(--danger)" }}>
            {isOwn
              ? (en ? "Hidden by the editors. Only you can see this note." : "Ascunsă de editori. Doar tu vezi această notă.")
              : (en ? "Hidden. Readers don't see this note." : "Ascunsă. Cititorii nu văd această notă.")}
          </p>
        )}
        {editing ? (
          <div className="mt-3 grid gap-2.5">
            <textarea
              ref={boxRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && !saving) { e.stopPropagation(); setDraft(null); } }}
              className="sb-input"
              style={{ minHeight: 96, fontSize: 17, lineHeight: 1.55 }}
              maxLength={NOTE_MAX}
              aria-label={en ? "Your note" : "Nota ta"}
            />
            <div className="flex items-center gap-2 justify-end">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="sb-btn sb-btn-ghost" style={{ minHeight: 40, padding: "8px 16px" }}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {en ? "Cancel" : "Anulează"}
              </button>
              <button type="button" {...resting(saving || !draft.trim(), () => void save())} className="sb-btn" style={{ minHeight: 40, padding: "8px 16px" }}>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {saving ? (en ? "Saving…" : "Se salvează…") : (en ? "Save" : "Salvează")}
              </button>
            </div>
          </div>
        ) : (
          <p className="m-0 mt-1" style={{ fontSize: 17, lineHeight: 1.6, color: "var(--text)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {note.content}
          </p>
        )}
      </div>
    </article>
  );
};
