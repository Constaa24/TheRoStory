import React from "react";
import { useParams } from "react-router-dom";
import { EditorFrame } from "@/components/editor/EditorFrame";
import { FormBlock } from "@/components/editor/Field";
import { FrameList } from "@/components/editor/FrameList";
import { PictureField } from "@/components/editor/PictureField";
import { TwoLanguages } from "@/components/editor/TwoLanguages";
import { useStoryEditor } from "@/components/editor/use-story-editor";
import { visualEssay } from "@/components/editor/visual-essay";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";

const VisualEssayEditor: React.FC<{ id: string | null }> = ({ id }) => {
  const editor = useStoryEditor(visualEssay, id);
  const { form, set, language } = editor;
  const en = language === "en";
  return (
    <EditorFrame
      editor={editor}
      kind={en ? "Visual essay" : "Eseu vizual"}
      heading={id ? (en ? "Edit visual essay" : "Editează eseul vizual") : (en ? "Build a visual essay" : "Construiește un eseu vizual")}
      intro={en
        ? "Order your frames as a sequence. Each image has its caption beside it on the page."
        : "Ordonează cadrele ca o secvență. Fiecare imagine are legenda alături, în pagină."}
      labels={en ? { publish: "Publish visual essay", schedule: "Schedule visual essay" } : { publish: "Publică eseul", schedule: "Programează eseul" }}
      aside={
        <FormBlock title={en ? "Cover picture (optional)" : "Imaginea de copertă (opțional)"}>
          <p className="ed-help">
            {en
              ? "The picture on the story’s card. It is not one of the frames. Left empty, the first frame is used."
              : "Imaginea de pe cartonașul poveștii. Nu este unul dintre cadre. Dacă rămâne goală, se folosește primul cadru."}
          </p>
          <PictureField
            editor={editor}
            name="posterUrl"
            value={form.posterUrl}
            onChange={(url) => set({ posterUrl: url })}
            folder="stories/posters"
            texts={en ? {
              upload: "Upload a cover", replace: "Replace the cover", remove: "Remove the cover", removed: "Cover removed", link: "Or paste the link of an uploaded picture",
            } : {
              upload: "Încarcă o copertă", replace: "Înlocuiește coperta", remove: "Elimină coperta", removed: "Coperta a fost eliminată", link: "Sau lipește linkul unei imagini încărcate",
            }}
          />
        </FormBlock>
      }
    >
      <FrameList editor={editor} />
      <FormBlock title={en ? "Description" : "Descriere"}>
        <p className="ed-help">
          {en ? "Shown under the pictures. The first paragraph opens it, in larger letters." : "Afișată sub imagini. Primul paragraf o deschide, cu litere mai mari."}
        </p>
        <TwoLanguages
          value={{ en: form.descriptionEn, ro: form.descriptionRo }}
          onChange={({ en: descriptionEn, ro: descriptionRo }) => set(descriptionEn !== undefined ? { descriptionEn } : { descriptionRo })}
          max={ARTICLE_LIMITS.CONTENT_MAX}
          rows={6}
          about={en ? "description" : "descriere"}
          language={language}
        />
      </FormBlock>
    </EditorFrame>
  );
};

const CarouselStoryCreate: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  // Another story is another editor, never this one with new content.
  return <VisualEssayEditor key={id ?? "new"} id={id ?? null} />;
};

export default CarouselStoryCreate;
