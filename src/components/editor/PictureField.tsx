import React, { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { asMb, isArchiveMediaUrl, MAX_IMAGE_BYTES } from "@/lib/data/storage";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";
import { storageImage } from "@/lib/image-url";
import { DropZone, useFileDrop, useFilePicker } from "./DropZone";
import { Field } from "./Field";
import type { StoryEditor } from "./use-story-editor";

export const PICTURE_TYPES = "image/jpeg,image/png,image/webp,image/avif,image/gif";
export const PICTURE_LIMIT = `JPG · PNG · WebP · ${asMb(MAX_IMAGE_BYTES)} MB`;

/** An `onError` for a resized picture that can't be made: the original takes its place. */
export const orOriginal = (url: string) => (e: React.SyntheticEvent<HTMLImageElement>) => {
  if (e.currentTarget.src !== url) e.currentTarget.src = url;
};

/**
 * One picture of a story: upload it (or drop it), replace it, take it off
 * (with Undo), or paste the link of one already in the archive.
 */
export const PictureField: React.FC<{
  editor: StoryEditor<object>;
  /** The form's name for it. */
  name: string;
  value: string;
  onChange: (url: string) => void;
  /** Where in the archive's storage it goes. */
  folder?: string;
  /** Shown 16:9, as a film's poster is. */
  wide?: boolean;
  texts: { upload: string; replace: string; remove: string; removed: string; link: string };
  /** Beside Replace and Remove, or under the empty box. */
  children?: React.ReactNode;
}> = ({ editor, name, value, onChange, folder, wide, texts, children }) => {
  const { language, errorFor, uploadPicture, offerUndo } = editor;
  const en = language === "en";
  const [sending, setSending] = useState(false);
  // A link being typed is not a picture yet, and one from elsewhere never will be.
  const shown = !!value && isArchiveMediaUrl(value);

  // The buttons change places as a picture comes and goes; whoever was on
  // one of them with the keyboard stays with the field.
  const box = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  useEffect(() => {
    if (inside.current && document.activeElement === document.body) box.current?.focus();
  }, [shown, sending]);

  const send = async ([file]: File[]) => {
    if (!file || sending) return;
    setSending(true);
    const url = await uploadPicture(file, folder);
    setSending(false);
    if (!url) return;
    onChange(url);
    toast.success(en ? "Picture uploaded" : "Imagine încărcată");
  };
  const picker = useFilePicker({ accept: PICTURE_TYPES, onFiles: (files) => void send(files) });
  const { over, drop } = useFileDrop((files) => void send(files), shown && !sending);

  return (
    <div className="ed-stack" data-field={name}>
      <div
        ref={box}
        tabIndex={-1}
        className="ed-stack"
        onFocus={() => { inside.current = true; }}
        onBlur={(e) => { if (e.relatedTarget) inside.current = false; }}
      >
        {shown ? (
          <>
            <div className={`ph ed-picture${wide ? " is-wide" : ""}`} data-tone="warm" data-over={over ? "" : undefined} {...drop}>
              <img key={value} src={storageImage(value, "card")} onError={orOriginal(value)} alt="" />
            </div>
            {picker.input}
            <div className="ed-row">
              <button type="button" className="ed-small" disabled={sending} onClick={picker.open} aria-label={sending ? undefined : texts.replace}>
                {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Upload className="w-4 h-4" aria-hidden="true" />}
                {sending ? (en ? "Uploading…" : "Se încarcă…") : (en ? "Replace" : "Înlocuiește")}
              </button>
              <button
                type="button"
                className="ed-small is-danger"
                disabled={sending}
                aria-label={texts.remove}
                onClick={() => {
                  const was = value;
                  onChange("");
                  offerUndo(texts.removed, () => onChange(was));
                }}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                {en ? "Remove" : "Elimină"}
              </button>
              {children}
            </div>
          </>
        ) : (
          <>
            <DropZone
              icon={ImageIcon}
              label={texts.upload}
              hint={PICTURE_LIMIT}
              accept={PICTURE_TYPES}
              onFiles={(files) => void send(files)}
              progress={sending ? { text: en ? "Uploading…" : "Se încarcă…" } : null}
              className={wide ? "is-wide" : ""}
              language={language}
            />
            {children && <div className="ed-row">{children}</div>}
          </>
        )}
      </div>
      <Field label={texts.link} error={errorFor(name)}>
        <input
          type="url"
          inputMode="url"
          placeholder="https://…"
          autoComplete="off"
          value={value}
          maxLength={ARTICLE_LIMITS.MEDIA_URL_MAX}
          onChange={(e) => onChange(e.target.value.trim())}
        />
      </Field>
    </div>
  );
};
