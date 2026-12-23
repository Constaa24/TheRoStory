import React from "react";
import { useParams } from "react-router-dom";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChapterFields } from "@/components/editor/ChapterFields";
import { EditorFrame } from "@/components/editor/EditorFrame";
import { Field, FormBlock } from "@/components/editor/Field";
import { PictureField } from "@/components/editor/PictureField";
import { textStory } from "@/components/editor/text-story";
import { useStoryEditor } from "@/components/editor/use-story-editor";
import { getArticleKindLabel } from "@/lib/article-utils";
import type { ArticleSubtype } from "@/lib/data/story";

const FORMATS: Record<ArticleSubtype, { en: [string, string]; ro: [string, string] }> = {
  essay: {
    en: ["Essay", "Essay layout with a drop cap on the first chapter."],
    ro: ["Eseu", "Aspect de eseu, cu literă inițială în primul capitol."],
  },
  poetry: {
    en: ["Poem", "Line breaks are preserved; no drop cap."],
    ro: ["Poem", "Pauzele de rând sunt păstrate; fără literă inițială."],
  },
  short_story: {
    en: ["Short story", "Prose layout without a drop cap."],
    ro: ["Povestire", "Aspect de proză, fără literă inițială."],
  },
};

const TextStoryEditor: React.FC<{ id: string | null }> = ({ id }) => {
  const editor = useStoryEditor(textStory, id);
  const { form: { subtype, mediaUrl }, set, language } = editor;
  const en = language === "en";
  return (
    <EditorFrame
      editor={editor}
      kind={getArticleKindLabel({ type: "text", subtype }, language)}
      heading={id ? (en ? "Edit story" : "Editează povestea") : (en ? "Write a story" : "Scrie o poveste")}
      intro={en
        ? "Up to ten chapters, in two languages. With more than one chapter, each opens under a Roman numeral; an essay’s first chapter also opens with a drop cap."
        : "Până la zece capitole, în două limbi. Când sunt mai multe capitole, fiecare începe cu o cifră romană; primul capitol al unui eseu începe și cu o literă inițială."}
      labels={en ? { publish: "Publish story", schedule: "Schedule story" } : { publish: "Publică povestea", schedule: "Programează povestea" }}
      details={
        <Field label="Format" hint={FORMATS[subtype][language][1]}>
          <Select value={subtype} onValueChange={(v) => set({ subtype: v as ArticleSubtype })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(FORMATS) as ArticleSubtype[]).map((f) => <SelectItem key={f} value={f}>{FORMATS[f][language][0]}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      }
      aside={
        <FormBlock title={en ? "Cover picture" : "Imaginea de copertă"}>
          <PictureField
            editor={editor}
            name="mediaUrl"
            value={mediaUrl}
            onChange={(url) => set({ mediaUrl: url })}
            texts={en ? {
              upload: "Upload a cover", replace: "Replace the cover", remove: "Remove the cover", removed: "Cover removed", link: "Or paste the link of an uploaded picture",
            } : {
              upload: "Încarcă o copertă", replace: "Înlocuiește coperta", remove: "Elimină coperta", removed: "Coperta a fost eliminată", link: "Sau lipește linkul unei imagini încărcate",
            }}
          />
        </FormBlock>
      }
    >
      <ChapterFields editor={editor} />
    </EditorFrame>
  );
};

const TextStoryCreate: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  // Another story is another editor, never this one with new content.
  return <TextStoryEditor key={id ?? "new"} id={id ?? null} />;
};

export default TextStoryCreate;
