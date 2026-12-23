import React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";
import { COUNTIES, LOCATION_NONE } from "@/lib/constants";
import { countyName } from "@/lib/story-facts";
import { Field, FormBlock } from "./Field";
import type { StoryEditor } from "./use-story-editor";

/** What every story has: its two titles, its shelf and its county. */
export const StoryDetails: React.FC<{ editor: StoryEditor<object>; children?: React.ReactNode }> = ({ editor, children }) => {
  const { form, set, errorFor, shelves, language } = editor;
  const en = language === "en";
  return (
    <FormBlock title={en ? "Story details" : "Detalii poveste"}>
      <Field label={en ? "Title (English)" : "Titlu (engleză)"} name="titleEn" required error={errorFor("titleEn")}>
        <input type="text" lang="en" value={form.titleEn} maxLength={ARTICLE_LIMITS.TITLE_MAX} autoComplete="off" onChange={(e) => set({ titleEn: e.target.value })} />
      </Field>
      <Field label={en ? "Title (Romanian)" : "Titlu (română)"} name="titleRo" required error={errorFor("titleRo")}>
        <input type="text" lang="ro" value={form.titleRo} maxLength={ARTICLE_LIMITS.TITLE_MAX} autoComplete="off" onChange={(e) => set({ titleRo: e.target.value })} />
      </Field>
      <Field label={en ? "Shelf" : "Raft"} name="categoryId" required error={errorFor("categoryId")}>
        <Select value={form.categoryId} onValueChange={(categoryId) => set({ categoryId })}>
          <SelectTrigger>
            <SelectValue placeholder={en ? "Choose a shelf" : "Alege un raft"} />
          </SelectTrigger>
          <SelectContent>
            {shelves.map((s) => <SelectItem key={s.id} value={s.id}>{en ? s.nameEn : s.nameRo}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field label={en ? "County" : "Județ"}>
        <Select value={form.location || LOCATION_NONE} onValueChange={(v) => set({ location: v === LOCATION_NONE ? "" : v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={LOCATION_NONE}>{en ? "— None —" : "— Niciunul —"}</SelectItem>
            {COUNTIES.map((c) => <SelectItem key={c} value={c}>{countyName(c, language)}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      {children}
    </FormBlock>
  );
};
