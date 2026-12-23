import React from "react";
import { useParams } from "react-router-dom";
import { EditorFrame } from "@/components/editor/EditorFrame";
import { FormBlock } from "@/components/editor/Field";
import { FilmExtrasFields } from "@/components/editor/FilmExtrasFields";
import { FilmFields } from "@/components/editor/FilmFields";
import { filmStory } from "@/components/editor/film-story";
import { TwoLanguages } from "@/components/editor/TwoLanguages";
import { useFilmFiles } from "@/components/editor/use-film-files";
import { useStoryEditor } from "@/components/editor/use-story-editor";
import { ARTICLE_LIMITS } from "@/lib/data/save-story";

const FilmEditor: React.FC<{ id: string | null }> = ({ id }) => {
  const editor = useStoryEditor(filmStory, id);
  const files = useFilmFiles(editor);
  const { form, set, language } = editor;
  const en = language === "en";
  return (
    <EditorFrame
      editor={editor}
      kind="Film"
      heading={id ? (en ? "Edit film" : "Editează filmul") : (en ? "Publish a film" : "Publică un film")}
      intro={en
        ? "Upload the film and, if you like, a poster of your own. The synopsis is shown under it."
        : "Încarcă filmul și, dacă vrei, un afiș al tău. Sinopsisul apare sub el."}
      labels={en ? { publish: "Publish film", schedule: "Schedule film" } : { publish: "Publică filmul", schedule: "Programează filmul" }}
      busy={files.makingPoster ? (en ? "Making the poster…" : "Se face afișul…") : files.percent !== null ? `${en ? "Uploading…" : "Se încarcă…"} ${files.percent}%` : null}
    >
      <FilmFields editor={editor} files={files} />
      <FormBlock title={en ? "Synopsis" : "Sinopsis"}>
        <p className="ed-help">
          {en
            ? "Shown under the film. The first paragraph opens it, in larger letters; a long text folds after a few lines."
            : "Afișat sub film. Primul paragraf îl deschide, cu litere mai mari; un text lung se pliază după câteva rânduri."}
        </p>
        <TwoLanguages
          value={{ en: form.descriptionEn, ro: form.descriptionRo }}
          onChange={({ en: descriptionEn, ro: descriptionRo }) => set(descriptionEn !== undefined ? { descriptionEn } : { descriptionRo })}
          max={ARTICLE_LIMITS.CONTENT_MAX}
          rows={6}
          about={en ? "synopsis" : "sinopsis"}
          language={language}
        />
      </FormBlock>
      <FilmExtrasFields editor={editor} files={files} />
    </EditorFrame>
  );
};

const VideoStoryCreate: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  // Another story is another editor, never this one with new content.
  return <FilmEditor key={id ?? "new"} id={id ?? null} />;
};

export default VideoStoryCreate;
