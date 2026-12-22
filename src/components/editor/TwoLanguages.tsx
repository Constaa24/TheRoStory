import React from "react";
import { Field } from "./Field";
import type { Lang } from "./story-form";

/**
 * One text in the site's two languages, side by side where there is room.
 * Each box says which language it holds (`lang`), so spelling is checked and
 * read out in that language.
 */
export const TwoLanguages: React.FC<{
  value: { en: string; ro: string };
  onChange: (patch: Partial<Record<Lang, string>>) => void;
  max: number;
  rows: number;
  language: Lang;
  /** What the two boxes are, when it isn't plain from the block's title: "chapter 2". */
  about?: string;
  labels?: Record<Lang, string>;
  placeholders?: Record<Lang, string>;
  /** How much of the room is used, under each box. */
  counted?: boolean;
  /** The first box's name in the form (see Field). */
  name?: string;
  error?: string;
}> = ({ value, onChange, max, rows, language, about, labels, placeholders, counted, name, error }) => {
  const label = labels ?? (language === "en" ? { en: "English", ro: "Romanian" } : { en: "Engleză", ro: "Română" });
  return (
    <div className="ed-pair">
      {(["en", "ro"] as const).map((l) => (
        <Field
          key={l}
          label={label[l]}
          about={about}
          name={l === "en" ? name : undefined}
          error={l === "en" ? error : undefined}
          hint={counted ? <span className="tabular-nums">{value[l].length} / {max}</span> : undefined}
        >
          <textarea
            lang={l}
            rows={rows}
            style={{ "--rows": rows } as React.CSSProperties}
            maxLength={max}
            value={value[l]}
            placeholder={placeholders?.[l]}
            onChange={(e) => onChange({ [l]: e.target.value })}
          />
        </Field>
      ))}
    </div>
  );
};
