import React from "react";
import { Field, FormBlock } from "./Field";
import {
  scheduleProblem, statusFrom, toLocalInput,
  type CheckItem, type Lang, type PublishStatus,
} from "./story-form";

const STATUS: Record<Lang, Record<PublishStatus, string>> = {
  en: { draft: "Draft", scheduled: "Scheduled", published: "Published" },
  ro: { draft: "Ciornă", scheduled: "Programată", published: "Publicată" },
};

const WHO_SEES_IT: Record<Lang, Record<PublishStatus, string>> = {
  en: { draft: "Only you and the other editors can see it.", scheduled: "A draft until then.", published: "Readers can see it." },
  ro: { draft: "O vedeți doar tu și ceilalți editori.", scheduled: "Ciornă până atunci.", published: "Cititorii o pot vedea." },
};

/**
 * "Publishing": a story is a draft, scheduled for a time, or published, and
 * a short list says what a finished story usually has. Only an editor
 * (admin) sets the status; the database holds everyone else to that. The
 * list advises, it doesn't forbid: some stories have no single place on the
 * map, and say so.
 */
export const PublishingFields: React.FC<{
  language: Lang;
  isAdmin: boolean;
  published: boolean;
  /** A datetime-local value, or "" when not scheduled. */
  publishAt: string;
  onChange: (next: { published: boolean; publishAt: string }) => void;
  checklist: CheckItem[];
}> = ({ language, isAdmin, published, publishAt, onChange, checklist }) => {
  const en = language === "en";
  const status = statusFrom(published, publishAt);

  // Choosing "Scheduled" proposes tomorrow at nine, so the choice always
  // carries a time; clearing the time makes the story a draft again.
  const pick = (next: PublishStatus) => {
    if (next !== "scheduled") return onChange({ published: next === "published", publishAt: "" });
    const nine = new Date();
    nine.setDate(nine.getDate() + 1);
    nine.setHours(9, 0, 0, 0);
    onChange({ published: false, publishAt: publishAt || toLocalInput(nine.toISOString()) });
  };

  return (
    <FormBlock title={en ? "Publishing" : "Publicare"}>
      {isAdmin ? (
        <>
          <fieldset className="ed-status">
            <legend className="ed-label">{en ? "Status" : "Stare"}</legend>
            <div className="ed-row">
              {(["draft", "scheduled", "published"] as const).map((s) => (
                <label key={s} className="rs-radio-chip">
                  <input type="radio" name="publish-status" value={s} checked={status === s} onChange={() => pick(s)} />
                  <span className="rs-radio-face">{STATUS[language][s]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {status === "scheduled" && (
            <Field
              label={en ? "Publish at" : "Publică la"}
              name="publishAt"
              // Shown as soon as it is true: a time already past is never a surprise at save.
              error={scheduleProblem(published, publishAt, language) ?? undefined}
              hint={en
                ? "Your own clock. It goes live within five minutes of this, at the top of the home page."
                : "Ora ta locală. Apare în cel mult cinci minute după aceea, în capul paginii principale."}
            >
              <input
                type="datetime-local"
                value={publishAt}
                min={toLocalInput(new Date().toISOString())}
                onChange={(e) => onChange({ published: false, publishAt: e.target.value })}
              />
            </Field>
          )}
          <p className="ed-hint">{WHO_SEES_IT[language][status]}</p>
        </>
      ) : (
        <p className="ed-hint">{en ? "A draft. An editor publishes it." : "Ciornă. O publică un editor."}</p>
      )}

      <div>
        <p className="ed-label">{en ? "Before it goes out" : "Înainte de publicare"}</p>
        <ul className="ed-checks">
          {checklist.map((c) => (
            <li key={c.label} data-done={c.done ? "" : undefined}>
              <span aria-hidden="true" className="rs-check-knot" data-done={c.done ? "" : undefined} />
              {c.label}
              <span className="sr-only">{c.done ? (en ? " (done)" : " (gata)") : (en ? " (missing)" : " (lipsește)")}</span>
            </li>
          ))}
        </ul>
      </div>
    </FormBlock>
  );
};
