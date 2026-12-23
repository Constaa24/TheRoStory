import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MOMENT_LIMITS } from "@/lib/data/save-story";
import { toRoman } from "@/lib/story-facts";
import { Field } from "./Field";
import { TwoLanguages } from "./TwoLanguages";
import { insertAt } from "./story-form";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { CHAPTER_MAX, EMPTY_CHAPTER, MAX_CHAPTERS, type Chapter, type Moment, type TextForm } from "./text-story";
import type { StoryEditor } from "./use-story-editor";

/** One chapter's date on the story's own timeline: folded away until it has one. */
const MomentFields: React.FC<{
  value: Moment;
  onChange: (patch: Partial<Moment>) => void;
  index: number;
  error?: string;
  en: boolean;
}> = ({ value, onChange, index, error, en }) => {
  const when = value[en ? "when_en" : "when_ro"] || value.when_en || value.when_ro;
  const label = value[en ? "label_en" : "label_ro"] || value.label_en || value.label_ro;
  const [open, setOpen] = useState(!!(when || label));
  // What needs fixing is never folded away; it stays open once it is fixed.
  useEffect(() => { if (error) setOpen(true); }, [error]);
  const about = en ? `chapter ${index + 1}` : `capitolul ${index + 1}`;
  const line = (key: keyof Moment, text: string, lang: "en" | "ro", placeholder: string, max: number, name?: string) => (
    <Field label={text} about={about} name={name} error={name ? error : undefined}>
      <input type="text" lang={lang} value={value[key]} maxLength={max} placeholder={placeholder} autoComplete="off" onChange={(e) => onChange({ [key]: e.target.value })} />
    </Field>
  );
  return (
    <details className="ed-moment" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {en ? "Moment on the timeline (optional)" : "Moment pe linia timpului (opțional)"}
        {(when || label) && <span className="ed-hint">{[when, label].filter(Boolean).join(" · ")}</span>}
      </summary>
      <div className="ed-stack">
        <p className="ed-help">
          {en
            ? "Give two or more chapters a date and a few words, and the story opens with a small timeline that links to them: 1383 · The first stones."
            : "Dă unui număr de cel puțin două capitole o dată și câteva cuvinte, iar povestea se deschide cu o mică linie a timpului spre ele: 1383 · Primele pietre."}
        </p>
        <div className="ed-pair">
          {line("when_en", en ? "When (English)" : "Când (engleză)", "en", "1383", MOMENT_LIMITS.WHEN_MAX, `moment-${index}`)}
          {line("when_ro", en ? "When (Romanian)" : "Când (română)", "ro", value.when_en || "1383", MOMENT_LIMITS.WHEN_MAX)}
          {line("label_en", en ? "In a few words (English)" : "În câteva cuvinte (engleză)", "en", "The first stones", MOMENT_LIMITS.LABEL_MAX)}
          {line("label_ro", en ? "In a few words (Romanian)" : "În câteva cuvinte (română)", "ro", "Primele pietre", MOMENT_LIMITS.LABEL_MAX)}
        </div>
      </div>
    </details>
  );
};

/** A text story's chapters, in both languages. */
export const ChapterFields: React.FC<{ editor: StoryEditor<TextForm> }> = ({ editor: { form: { chapters, subtype }, set, errorFor, offerUndo, language } }) => {
  const en = language === "en";
  const list = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(list);
  const full = chapters.length >= MAX_CHAPTERS;

  const change = (index: number, patch: Partial<Chapter>) =>
    set((f) => ({ chapters: f.chapters.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));

  const add = () => {
    set((f) => (f.chapters.length < MAX_CHAPTERS ? { chapters: [...f.chapters, EMPTY_CHAPTER] } : {}));
    focusAfter(`[data-chapter="${chapters.length}"] textarea`);
  };

  const remove = (index: number) => {
    const gone = chapters[index];
    set((f) => ({ chapters: f.chapters.filter((_, i) => i !== index) }));
    focusAfter(`[data-chapter="${Math.min(index, chapters.length - 2)}"]`);
    // Both languages go at once, so a slip of the finger can be taken back.
    offerUndo(en ? `Chapter ${index + 1} removed` : `Capitolul ${index + 1} a fost eliminat`, () =>
      set((f) => (f.chapters.length < MAX_CHAPTERS ? { chapters: insertAt(f.chapters, index, gone) } : {})));
  };

  return (
    <div ref={list} className="ed-stack is-wide">
      <div className="ed-list-head">
        <div>
          <h2 className="rs-eyebrow">{en ? "Chapters" : "Capitole"}</h2>
          <p className="ed-list-count tabular-nums">{chapters.length} / {MAX_CHAPTERS}</p>
        </div>
        <p className="ed-help">
          {en
            ? "Start a paragraph with > to make it a pull quote. A first line “# A title” names the chapter."
            : "Începe un paragraf cu > pentru un citat scos în evidență. Un prim rând „# Un titlu” denumește capitolul."}
        </p>
      </div>

      {chapters.map((chapter, i) => {
        const about = en ? `chapter ${i + 1}` : `capitolul ${i + 1}`;
        return (
          <section key={i} className="ed-block" data-chapter={i} tabIndex={-1} aria-label={en ? `Chapter ${i + 1}` : `Capitolul ${i + 1}`}>
            <div className="ed-item-head">
              <span className="ed-numeral" aria-hidden="true">{toRoman(i + 1)}.</span>
              <h3 className="rs-eyebrow">{en ? `Chapter ${i + 1}` : `Capitolul ${i + 1}`}</h3>
              {/* Only an essay's first chapter gets one (EditorialArticle). */}
              {i === 0 && subtype === "essay" && <span className="ed-hint">{en ? "opens with a drop cap" : "începe cu o literă inițială mare"}</span>}
              {chapters.length > 1 && (
                <button type="button" className="ed-tool is-danger" onClick={() => remove(i)} aria-label={en ? `Remove chapter ${i + 1}` : `Elimină capitolul ${i + 1}`}>
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <TwoLanguages
              value={chapter}
              onChange={(patch) => change(i, patch)}
              max={CHAPTER_MAX}
              rows={8}
              counted
              about={about}
              name={i === 0 ? "chapters" : undefined}
              error={i === 0 ? errorFor("chapters") : undefined}
              placeholders={{
                en: en ? "Write this chapter in English…" : "Scrie acest capitol în engleză…",
                ro: en ? "Write this chapter in Romanian…" : "Scrie acest capitol în română…",
              }}
              language={language}
            />
            <MomentFields
              value={chapter.moment}
              onChange={(patch) => change(i, { moment: { ...chapter.moment, ...patch } })}
              index={i}
              error={errorFor(`moment-${i}`)}
              en={en}
            />
          </section>
        );
      })}

      <div className="ed-row">
        <button type="button" className="rs-btn rs-btn-ghost" onClick={add} disabled={full}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          {en ? "Add chapter" : "Adaugă capitol"}
        </button>
        <p className="ed-hint">
          {full
            ? (en ? `A story holds up to ${MAX_CHAPTERS} chapters.` : `O poveste are cel mult ${MAX_CHAPTERS} capitole.`)
            : (en ? "Chapters left empty are not saved." : "Capitolele rămase goale nu se salvează.")}
        </p>
      </div>
    </div>
  );
};
