import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";
import { PICTURE_TYPES } from "@/lib/data/storage";
import { countLabel } from "@/lib/article-utils";
import { storageCrop } from "@/lib/image-url";
import { DropZone } from "./DropZone";
import { orOriginal, PICTURE_LIMIT } from "./PictureField";
import { TwoLanguages } from "./TwoLanguages";
import { insertAt, moveItem } from "./story-form";
import { useFocusAfter } from "./use-focus-after";
import type { EssayForm, Frame } from "./visual-essay";
import type { StoryEditor } from "./use-story-editor";

const MAX = ARTICLE_LIMITS.MEDIA_URLS_MAX;

/** A visual essay's pictures, in order, each with its caption beside it. */
export const FrameList: React.FC<{ editor: StoryEditor<EssayForm> }> = ({ editor }) => {
  const { form: { frames, posterUrl }, set, errorFor, uploadPicture, offerUndo, language } = editor;
  const en = language === "en";
  const [sending, setSending] = useState<{ at: number; of: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(list);
  const room = MAX - frames.length;
  const captioned = frames.filter((f) => f.en.trim() || f.ro.trim()).length;
  const error = errorFor("frames");

  // Several pictures can come at once; they go up one after another and keep
  // the order they were chosen in.
  const add = async (files: File[]) => {
    const batch = files.slice(0, room);
    if (batch.length < files.length) {
      toast.info(en
        ? `Only ${batch.length} of ${files.length} fit: a visual essay holds ${MAX} pictures.`
        : `Doar ${batch.length} din ${files.length} încap: un eseu vizual are cel mult ${countLabel(MAX, "image", "ro")}.`);
    }
    let sent = 0;
    for (const [i, file] of batch.entries()) {
      setSending({ at: i + 1, of: batch.length });
      const url = await uploadPicture(file, "carousels", batch.length > 1);
      if (!url) continue;
      sent += 1;
      set((f) => ({ frames: [...f.frames, { url, en: "", ro: "" }] }));
    }
    setSending(null);
    if (sent) toast.success(en ? `${countLabel(sent, "image", "en")} uploaded` : sent === 1 ? "Imagine încărcată" : `${countLabel(sent, "image", "ro")} încărcate`);
  };

  const change = (index: number, patch: Partial<Frame>) =>
    set((f) => ({ frames: f.frames.map((x, i) => (i === index ? { ...x, ...patch } : x)) }));

  const move = (from: number, to: number, button: string) => {
    if (to < 0 || to >= frames.length || to === from) return;
    set((f) => ({ frames: moveItem(f.frames, from, to) }));
    focusAfter(`[data-frame="${to}"] [data-move="${button}"]`);
  };

  const remove = (index: number) => {
    const gone = frames[index];
    set((f) => ({ frames: f.frames.filter((_, i) => i !== index) }));
    focusAfter(frames.length > 1 ? `[data-frame="${Math.min(index, frames.length - 2)}"]` : ".ed-drop");
    offerUndo(en ? `Frame ${index + 1} removed` : `Cadrul ${index + 1} a fost eliminat`, () =>
      set((f) => (f.frames.length < MAX ? { frames: insertAt(f.frames, index, gone) } : {})));
  };

  return (
    <div ref={list} className="ed-stack is-wide">
      <div className="ed-list-head">
        <div>
          <h2 className="rs-eyebrow">{en ? "Frames" : "Cadre"}</h2>
          <p className="ed-list-count">
            {frames.length ? countLabel(frames.length, "frame", language) : (en ? "Add your first picture" : "Adaugă prima imagine")}
          </p>
        </div>
        <p className="ed-help">
          {en ? "Each picture is shown whole, with its caption beside it." : "Fiecare imagine apare întreagă, cu legenda alături."}
          {frames.length > 0 && (en ? ` With a caption: ${captioned} of ${frames.length}.` : ` Cu legendă: ${captioned} din ${frames.length}.`)}
        </p>
      </div>

      {frames.length > 0 && (
        <ol className="ed-frames">
          {frames.map((frame, i) => {
            const n = i + 1;
            const first = i === 0;
            const last = i === frames.length - 1;
            const step = (button: string, to: number, blocked: boolean, label: string, Icon: typeof ArrowUp) => (
              // aria-disabled, not disabled: a frame that reaches the end keeps the keyboard on its button.
              <button type="button" className="ed-tool" data-move={button} aria-disabled={blocked || undefined} aria-label={label} title={label} onClick={() => move(i, to, button)}>
                <Icon className="w-4 h-4" aria-hidden="true" />
              </button>
            );
            return (
              // The same picture twice is possible, if unlikely: then its place tells the two apart.
              <li key={frames.findIndex((f) => f.url === frame.url) === i ? frame.url : `${frame.url}#${i}`} className="ed-block ed-frame" data-frame={i} tabIndex={-1} aria-label={en ? `Frame ${n}` : `Cadrul ${n}`}>
                <div className="ph ed-frame-picture" data-tone="warm">
                  <img src={storageCrop(frame.url, 400, "avatar")} onError={orOriginal(frame.url)} alt="" loading="lazy" />
                </div>
                <div className="ed-item-head">
                  <h3 className="rs-eyebrow">{en ? `Frame ${n}` : `Cadrul ${n}`}</h3>
                  {/* Without a poster of its own, the story's card shows this one. */}
                  {first && !posterUrl && <span className="rs-status is-published">{en ? "Cover" : "Copertă"}</span>}
                  <div className="ed-tools">
                    {step("up", i - 1, first, en ? `Move frame ${n} earlier` : `Mută cadrul ${n} mai devreme`, ArrowUp)}
                    {step("down", i + 1, last, en ? `Move frame ${n} later` : `Mută cadrul ${n} mai târziu`, ArrowDown)}
                    {step("first", 0, first, en ? `Move frame ${n} to the start` : `Mută cadrul ${n} la început`, ArrowUpToLine)}
                    <button type="button" className="ed-tool is-danger" onClick={() => remove(i)} aria-label={en ? `Remove frame ${n}` : `Elimină cadrul ${n}`} title={en ? "Remove" : "Elimină"}>
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="ed-frame-captions">
                  <TwoLanguages
                    value={frame}
                    onChange={(patch) => change(i, patch)}
                    max={ARTICLE_LIMITS.MEDIA_CAPTION_MAX}
                    rows={3}
                    counted
                    about={en ? `frame ${n}` : `cadrul ${n}`}
                    labels={en ? { en: "Caption in English", ro: "Caption in Romanian" } : { en: "Legenda în engleză", ro: "Legenda în română" }}
                    placeholders={{
                      en: en ? "What this picture shows…" : "Ce arată imaginea…",
                      ro: en ? "The same, in Romanian…" : "Același lucru, în română…",
                    }}
                    language={language}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div data-field="frames">
        {room > 0 || sending ? (
          <DropZone
            icon={ImagePlus}
            label={en ? "Add pictures" : "Adaugă imagini"}
            hint={`${PICTURE_LIMIT} · ${frames.length} / ${MAX}`}
            accept={PICTURE_TYPES}
            multiple
            onFiles={(files) => void add(files)}
            progress={sending && {
              text: sending.of > 1
                ? (en ? `Uploading ${sending.at} of ${sending.of}…` : `Se încarcă ${sending.at} din ${sending.of}…`)
                : (en ? "Uploading…" : "Se încarcă…"),
            }}
            language={language}
          />
        ) : (
          <p className="ed-hint">
            {en ? `The essay is full: it holds ${MAX} pictures. Remove one to add another.` : `Eseul este plin: are cel mult ${countLabel(MAX, "image", "ro")}. Elimină una ca să adaugi alta.`}
          </p>
        )}
        {error && <p className="sb-error mt-2">{error}</p>}
      </div>
    </div>
  );
};
