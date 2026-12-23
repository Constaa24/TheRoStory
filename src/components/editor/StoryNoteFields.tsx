import React from "react";
import { NOTE_MAX } from "@/lib/data/save-story";
import { FormBlock } from "./Field";
import { TwoLanguages } from "./TwoLanguages";
import type { StoryEditor } from "./use-story-editor";

/** "About this story": an optional note shown beside the story. */
export const StoryNoteFields: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { form, set, language } }) => {
  const en = language === "en";
  return (
    <FormBlock title={en ? "About this story (optional)" : "Despre această poveste (opțional)"}>
      <p className="ed-help">
        {en
          ? "A few lines of context, shown beside the story: where it was written, what it answers to, why it matters."
          : "Câteva rânduri de context, afișate lângă poveste: unde a fost scrisă, la ce răspunde, de ce contează."}
      </p>
      <TwoLanguages
        value={form.note}
        onChange={(patch) => set((f) => ({ note: { ...f.note, ...patch } }))}
        max={NOTE_MAX}
        rows={4}
        counted
        about={en ? "about this story" : "despre această poveste"}
        language={language}
      />
    </FormBlock>
  );
};
