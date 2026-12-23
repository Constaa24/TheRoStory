import React, { useEffect, useRef } from "react";
import { AlertCircle, ArrowLeft, Loader2, Save } from "lucide-react";
import { PageHead } from "@/components/layout/PageHead";
import { useMediaQuery } from "@/hooks/use-media-query";
import { resting, scrollBehavior } from "@/lib/utils";
import { EditorQuestion } from "./EditorQuestion";
import { PlaceTimeFields } from "./PlaceTimeFields";
import { PublishingFields } from "./PublishingFields";
import { StoryDetails } from "./StoryDetails";
import { DraftOfferBanner, PreviewLink } from "./StoryDraftUi";
import { StoryNoteFields } from "./StoryNoteFields";
import type { StoryEditor } from "./use-story-editor";
import "./editor.css";

/** Goes to a field by its name in the form: the control that is wrong, or the first one there. */
const goTo = (field: string) => {
  const at = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
  if (!at) return;
  const control =
    at.querySelector<HTMLElement>('[aria-invalid="true"]') ??
    at.querySelector<HTMLElement>("input:not([hidden]), textarea, button") ?? at;
  control.focus({ preventScroll: true });
  at.scrollIntoView({ block: "center", behavior: scrollBehavior() });
};

/** What a save was stopped by, at the top of the form; each line leads to its field. */
const Problems: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { problems, stopped, language } }) => {
  const box = useRef<HTMLDivElement>(null);
  const id = React.useId();
  // Taken there each time a save is stopped, not as the list grows shorter.
  useEffect(() => { if (stopped) box.current?.focus(); }, [stopped]);
  if (problems.length === 0) return null;
  return (
    <div ref={box} role="group" tabIndex={-1} aria-labelledby={id} className="ed-problems">
      <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
      <div>
        <h2 id={id}>{language === "en" ? "Before it can be saved:" : "Înainte de salvare:"}</h2>
        <ul>
          {problems.map((p) => (
            <li key={`${p.field} ${p.message}`}>
              <button type="button" onClick={() => goTo(p.field)}>{p.message}</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

/** The story, or the shelves, could not be read: say so, and never open an empty form in its place. */
const LoadFailed: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { retry, leave, language } }) => {
  const en = language === "en";
  return (
    <div className="ed-container py-24" role="alert">
      <h1 className="rs-display" style={{ fontSize: "clamp(32px, 4vw, 48px)", lineHeight: 1.1 }}>
        {en ? "The story could not be loaded." : "Povestea nu a putut fi încărcată."}
      </h1>
      <p className="m-0 mt-4 max-w-[560px]" style={{ fontSize: 18, lineHeight: 1.6, color: "var(--text-dim)" }}>
        {en
          ? "Nothing has been changed. Check your connection and try again; the editor stays closed so that saving cannot replace the story with an empty one."
          : "Nu s-a schimbat nimic. Verifică conexiunea și încearcă din nou; editorul rămâne închis ca salvarea să nu înlocuiască povestea cu una goală."}
      </p>
      <div className="flex flex-wrap gap-3 mt-8">
        <button type="button" className="rs-btn" onClick={retry}>{en ? "Try again" : "Încearcă din nou"}</button>
        <button type="button" className="rs-btn rs-btn-ghost" onClick={() => void leave()}>{en ? "Back to the desk" : "Înapoi la birou"}</button>
      </div>
    </div>
  );
};

/** Preview, Cancel and Save, always at the foot of the screen. */
const SaveBar: React.FC<{ editor: StoryEditor<object>; labels: { publish: string; schedule: string }; busy?: string | null }> = ({ editor, labels, busy }) => {
  const { action, saving, uploading, storyId, save, leave, language } = editor;
  const en = language === "en";
  // Why Save has to wait, on the button itself.
  const waiting = saving ? (en ? "Saving…" : "Se salvează…") : busy || (uploading ? (en ? "Uploading…" : "Se încarcă…") : null);
  // The back-to-top button waits above the bar (storybook.css).
  useEffect(() => {
    document.body.dataset.saveBar = "on";
    return () => { delete document.body.dataset.saveBar; };
  }, []);
  return (
    <div className="ed-bar">
      <div className="ed-container rs-savebar">
        <PreviewLink editor={editor} />
        <button type="button" onClick={() => void leave()} disabled={saving} className="ed-bar-link">{en ? "Cancel" : "Anulează"}</button>
        <button type="button" {...resting(!!waiting, () => void save())} className="rs-btn">
          {waiting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
          {waiting ?? (action === "publish" ? labels.publish
            : action === "schedule" ? labels.schedule
            : storyId ? (en ? "Save changes" : "Salvează modificările")
            : (en ? "Save as draft" : "Salvează ca ciornă"))}
        </button>
      </div>
    </div>
  );
};

/**
 * The page around every story editor: its head, the offer of an unsaved
 * copy, what stopped a save, the fields all stories share, and the save bar.
 * A page passes in what is its own.
 */
export const EditorFrame: React.FC<{
  editor: StoryEditor<object>;
  /** The kind of story, as readers see it on its card. */
  kind: string;
  /** The page's heading, without its full stop. */
  heading: string;
  intro: string;
  labels: { publish: string; schedule: string };
  /** More fields for "Story details". */
  details?: React.ReactNode;
  /** Blocks for the side column. */
  aside?: React.ReactNode;
  /** Something other than an upload that Save has to wait for. */
  busy?: string | null;
  children: React.ReactNode;
}> = ({ editor, kind, heading, intro, labels, details, aside, busy, children }) => {
  const { status, storyId, language, form, set, isAdmin, checklist, leave } = editor;
  const en = language === "en";
  const wide = useMediaQuery("(min-width: 1024px)");

  // A file dropped beside a drop zone would open in place of the editor.
  useEffect(() => {
    const catchFile = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", catchFile);
    window.addEventListener("drop", catchFile);
    return () => {
      window.removeEventListener("dragover", catchFile);
      window.removeEventListener("drop", catchFile);
    };
  }, []);

  const head = (
    <PageHead
      title={heading}
      description={en ? "Editorial dashboard — story editor." : "Panou editorial — editor de povești."}
      language={language}
    >
      {/* As robots.txt says of everything under /admin. */}
      <meta name="robots" content="noindex, nofollow" />
    </PageHead>
  );

  if (status === "failed") return <>{head}<LoadFailed editor={editor} /></>;
  if (status === "loading") {
    return (
      <div className="flex h-screen items-center justify-center" role="status">
        {head}
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: "var(--gold)" }} aria-hidden="true" />
        <span className="sr-only">{en ? "Loading…" : "Se încarcă…"}</span>
      </div>
    );
  }

  const publishing = (
    <PublishingFields language={language} isAdmin={isAdmin} published={form.published} publishAt={form.publishAt} onChange={set} checklist={checklist} />
  );
  return (
    <>
      {head}
      <EditorQuestion editor={editor} />
      <div className="screen-anim pb-12">
        <header className="ed-hero">
          <div className="ed-container">
            <button type="button" onClick={() => void leave()} className="ed-back">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              {en ? "Back to dashboard" : "Înapoi la panou"}
            </button>
            <p className="rs-eyebrow">{storyId ? (en ? "Editing" : "Editare") : (en ? "New entry" : "Intrare nouă")} · {kind}</p>
            <h1 className="ed-title">{heading}.</h1>
            <p className="ed-intro">{intro}</p>
          </div>
        </header>

        <div className="ed-container ed-form">
          <DraftOfferBanner editor={editor} />
          <Problems editor={editor} />
          <div className="ed-cols">
            <div className="ed-side">
              <StoryDetails editor={editor}>{details}</StoryDetails>
              {aside}
              {wide && publishing}
            </div>
            <div className="ed-main">
              {children}
              <PlaceTimeFields editor={editor} />
              <StoryNoteFields editor={editor} />
              {/* On a phone it comes last, once the story is written. */}
              {!wide && publishing}
            </div>
          </div>
        </div>
      </div>
      {/* Outside the page's opening fade, which would hold a fixed bar at the
          end of the page until it is over. */}
      <SaveBar editor={editor} labels={labels} busy={busy} />
    </>
  );
};
