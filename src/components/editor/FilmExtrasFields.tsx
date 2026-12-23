import React, { useRef } from "react";
import { Check, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { FILM_LIMITS } from "@/lib/data/save-story";
import { countLabel } from "@/lib/article-utils";
import { resting } from "@/lib/utils";
import { useFilePicker } from "./DropZone";
import { FormBlock } from "./Field";
import { insertAt, type Lang } from "./story-form";
import { useFocusAfter } from "@/hooks/use-focus-after";
import type { FilmChapter, FilmForm } from "./film-story";
import type { FilmFiles } from "./use-film-files";
import type { StoryEditor } from "./use-story-editor";

const SUBTITLE_TYPES = ".srt,.vtt,text/vtt,application/x-subrip";

/** One language's subtitle file. */
const SubtitleRow: React.FC<{ lang: Lang; url: string | null; files: FilmFiles; en: boolean }> = ({ lang, url, files, en }) => {
  const picker = useFilePicker({ accept: SUBTITLE_TYPES, onFiles: ([file]) => void files.sendSubtitles(lang, file) });
  const name = lang === "en" ? (en ? "English" : "Engleză") : (en ? "Romanian" : "Română");
  const lines = url ? files.lines[url] : undefined;
  const sending = files.subtitlesFor === lang;
  return (
    <li className="ed-subtitle">
      <span className="ed-subtitle-name">
        {url && <Check className="w-4 h-4 shrink-0" style={{ color: "var(--gold)" }} aria-hidden="true" />}
        <strong>{name}</strong>
        <span className="ed-hint">
          {!url ? (en ? "no subtitles yet" : "fără subtitrare încă") : lines ? countLabel(lines, "subtitleLine", en ? "en" : "ro") : (en ? "uploaded" : "încărcată")}
        </span>
      </span>
      <span className="ed-row">
        {picker.input}
        <button
          type="button"
          className="ed-small"
          {...resting(files.subtitlesFor !== null, picker.open)}
          aria-label={en ? `${url ? "Replace" : "Upload"} the ${name} subtitles` : `${url ? "Înlocuiește" : "Încarcă"} subtitrarea în ${name.toLowerCase()}`}
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Upload className="w-4 h-4" aria-hidden="true" />}
          {url ? (en ? "Replace" : "Înlocuiește") : (en ? "Upload" : "Încarcă")}
        </button>
        {url && (
          <button type="button" className="ed-tool is-danger" onClick={() => files.removeSubtitles(lang)} aria-label={en ? `Remove the ${name} subtitles` : `Elimină subtitrarea în ${name.toLowerCase()}`}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  );
};

/** A film's subtitles, one file per language, and its chapters. */
export const FilmExtrasFields: React.FC<{ editor: StoryEditor<FilmForm>; files: FilmFiles }> = ({ editor, files }) => {
  const { form: { film }, set, errorFor, offerUndo, language } = editor;
  const en = language === "en";
  const list = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(list);
  const setChapters = (change: (chapters: FilmChapter[]) => FilmChapter[]) =>
    set((f) => ({ film: { ...f.film, chapters: change(f.film.chapters) } }));
  const change = (index: number, patch: Partial<FilmChapter>) =>
    setChapters((all) => all.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const full = film.chapters.length >= FILM_LIMITS.CHAPTERS_MAX;

  const add = () => {
    setChapters((all) => [...all, { time: all.length ? "" : "0:00", en: "", ro: "" }]);
    focusAfter(`[data-field="film-chapter-${film.chapters.length}"] input`);
  };
  const remove = (index: number) => {
    const gone = film.chapters[index];
    setChapters((all) => all.filter((_, i) => i !== index));
    focusAfter(film.chapters.length > 1 ? `[data-field="film-chapter-${Math.min(index, film.chapters.length - 2)}"]` : "[data-add]");
    offerUndo(en ? `Chapter ${index + 1} removed` : `Capitolul ${index + 1} a fost eliminat`, () => setChapters((all) => insertAt(all, index, gone)));
  };

  return (
    <FormBlock title={en ? "Subtitles and chapters (optional)" : "Subtitrări și capitole (opțional)"}>
      <p className="ed-help">
        {en
          ? "One subtitle file per language, .srt or .vtt. Whisper, CapCut or Subtitle Edit can make one from the film's narration: check it, then translate it. Viewers can turn subtitles on and off, and the transcript under the film is built from them."
          : "Un fișier de subtitrare pentru fiecare limbă, .srt sau .vtt. Whisper, CapCut sau Subtitle Edit îl pot genera din narațiunea filmului: verifică-l, apoi tradu-l. Cititorii pot porni sau opri subtitrarea, iar transcrierea de sub film se face din ea."}
      </p>
      <ul className="ed-subtitles">
        <SubtitleRow lang="en" url={film.en} files={files} en={en} />
        <SubtitleRow lang="ro" url={film.ro} files={files} en={en} />
      </ul>

      <div ref={list} className="ed-stack">
        <div>
          <h3 className="ed-label">{en ? "Chapters" : "Capitole"}</h3>
          <p className="ed-help">
            {en ? "Where each part of the film starts. They mark the progress bar and head the transcript." : "Unde începe fiecare parte a filmului. Apar pe bara de progres și ca titluri în transcriere."}
          </p>
        </div>
        {film.chapters.map((c, i) => {
          const n = i + 1;
          const field = `film-chapter-${i}`;
          const error = errorFor(field);
          const wrong = error ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {};
          return (
            <div key={i} className="ed-film-chapter" data-field={field} role="group" tabIndex={-1} aria-label={en ? `Chapter ${n}` : `Capitolul ${n}`}>
              <input type="text" className="is-time" value={c.time} onChange={(e) => change(i, { time: e.target.value })} placeholder="0:00" autoComplete="off" aria-label={en ? `Chapter ${n}, starts at (minutes:seconds)` : `Capitolul ${n}, începe la (minute:secunde)`} {...wrong} />
              <input type="text" lang="en" value={c.en} onChange={(e) => change(i, { en: e.target.value })} maxLength={FILM_LIMITS.CHAPTER_TITLE_MAX} placeholder={en ? "Title in English" : "Titlu în engleză"} aria-label={en ? `Chapter ${n}, English title` : `Capitolul ${n}, titlu în engleză`} />
              <input type="text" lang="ro" value={c.ro} onChange={(e) => change(i, { ro: e.target.value })} maxLength={FILM_LIMITS.CHAPTER_TITLE_MAX} placeholder={en ? "Title in Romanian" : "Titlu în română"} aria-label={en ? `Chapter ${n}, Romanian title` : `Capitolul ${n}, titlu în română`} />
              <button type="button" className="ed-tool is-danger" onClick={() => remove(i)} aria-label={en ? `Remove chapter ${n}` : `Elimină capitolul ${n}`}>
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
              {error && <p id={`${field}-error`} className="sb-error">{error}</p>}
            </div>
          );
        })}
        <div className="ed-row">
          <button type="button" className="rs-btn rs-btn-ghost" data-add disabled={full} onClick={add}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            {en ? "Add chapter" : "Adaugă capitol"}
          </button>
          {full && <p className="ed-hint">{en ? `A film holds up to ${FILM_LIMITS.CHAPTERS_MAX} chapters.` : `Un film are cel mult ${countLabel(FILM_LIMITS.CHAPTERS_MAX, "chapter", "ro")}.`}</p>}
        </div>
      </div>
    </FormBlock>
  );
};
