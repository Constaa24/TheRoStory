import React, { useState } from "react";
import { Clapperboard, Loader2, Trash2, Upload } from "lucide-react";
import { asMb, MAX_VIDEO_BYTES } from "@/lib/data/storage";
import { storageImage } from "@/lib/image-url";
import { DropZone, useFilePicker } from "./DropZone";
import { FormBlock } from "./Field";
import { PictureField } from "./PictureField";
import type { FilmForm } from "./film-story";
import type { FilmFiles } from "./use-film-files";
import type { StoryEditor } from "./use-story-editor";

const FILM_TYPES = ".mp4,.webm,.mov,.m4v,video/mp4,video/webm,video/quicktime";

/** The film itself: upload it, watch it, replace it, take it off. */
const FilmFile: React.FC<{ editor: StoryEditor<FilmForm>; files: FilmFiles }> = ({ editor: { form: { videoUrl, posterUrl }, errorFor, language }, files }) => {
  const en = language === "en";
  const { percent } = files;
  const send = ([film]: File[]) => { if (film) void files.sendFilm(film); };
  const picker = useFilePicker({ accept: FILM_TYPES, onFiles: send });
  // A phone's film can be in a format browsers don't play; readers would see nothing either.
  const [unplayable, setUnplayable] = useState("");
  const progress = percent === null ? null : {
    text: `${en ? "Uploading…" : "Se încarcă…"} ${percent}%`,
    percent,
    label: en ? "Film upload" : "Încărcarea filmului",
    onCancel: files.stopFilm,
  };
  return (
    <div className="ed-stack" data-field="videoUrl">
      {videoUrl && (
        <div className="video-frame">
          <video
            key={videoUrl}
            src={videoUrl}
            poster={storageImage(posterUrl, "card")}
            controls
            playsInline
            preload="metadata"
            onError={() => setUnplayable(videoUrl)}
            className="ed-video"
          />
        </div>
      )}
      {videoUrl && unplayable === videoUrl && (
        <p className="sb-error" role="alert">
          {en
            ? "This browser can't play the film, so many readers' won't either. Export it as MP4 (H.264) and replace it."
            : "Browserul acesta nu poate reda filmul, deci nici cele ale multor cititori. Exportă-l ca MP4 (H.264) și înlocuiește-l."}
        </p>
      )}
      {(!videoUrl || progress) && (
        <DropZone
          icon={Clapperboard}
          label={en ? "Upload the film" : "Încarcă filmul"}
          hint={`MP4 · WebM · MOV · ${asMb(MAX_VIDEO_BYTES)} MB`}
          accept={FILM_TYPES}
          onFiles={send}
          progress={progress}
          className={videoUrl ? "" : "is-wide"}
          language={language}
        />
      )}
      {videoUrl && !progress && (
        <div className="ed-row">
          {picker.input}
          <button type="button" className="ed-small" onClick={picker.open} aria-label={en ? "Replace the film" : "Înlocuiește filmul"}>
            <Upload className="w-4 h-4" aria-hidden="true" />{en ? "Replace" : "Înlocuiește"}
          </button>
          <button type="button" className="ed-small is-danger" onClick={files.removeFilm} aria-label={en ? "Remove the film" : "Elimină filmul"}>
            <Trash2 className="w-4 h-4" aria-hidden="true" />{en ? "Remove" : "Elimină"}
          </button>
        </div>
      )}
      {errorFor("videoUrl") && <p className="sb-error">{errorFor("videoUrl")}</p>}
    </div>
  );
};

/** The film and its poster. */
export const FilmFields: React.FC<{ editor: StoryEditor<FilmForm>; files: FilmFiles }> = ({ editor, files }) => {
  const { form, language } = editor;
  const en = language === "en";
  return (
    <>
      <FormBlock title="Film">
        <FilmFile editor={editor} files={files} />
      </FormBlock>
      <FormBlock title={en ? "Poster" : "Afiș"}>
        <p className="ed-help">
          {en
            ? "The picture on the film's card, and before it plays. One is made from the film when there is none."
            : "Imaginea de pe cartonașul filmului și dinainte să pornească. Dacă nu există, se face una din film."}
        </p>
        <PictureField
          editor={editor}
          name="posterUrl"
          value={form.posterUrl}
          onChange={files.setPoster}
          folder="stories/posters"
          wide
          texts={en ? {
            upload: "Upload a poster", replace: "Replace the poster", remove: "Remove the poster", removed: "Poster removed", link: "Or paste the link of an uploaded picture",
          } : {
            upload: "Încarcă un afiș", replace: "Înlocuiește afișul", remove: "Elimină afișul", removed: "Afișul a fost eliminat", link: "Sau lipește linkul unei imagini încărcate",
          }}
        >
          {files.makingPoster ? (
            <span className="ed-hint inline-flex items-center gap-2" role="status">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              {en ? "Making a poster from the film…" : "Se face un afiș din film…"}
            </span>
          ) : files.makePosterFromFilm && (
            <button type="button" className="ed-small" onClick={files.makePosterFromFilm}>
              <Clapperboard className="w-4 h-4" aria-hidden="true" />{en ? "Take one from the film" : "Ia unul din film"}
            </button>
          )}
        </PictureField>
      </FormBlock>
    </>
  );
};
