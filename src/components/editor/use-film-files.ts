import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { uploadSubtitleFile, uploadUserFile } from "@/lib/data/storage";
import { countLabel } from "@/lib/article-utils";
import { decodeSubtitleBytes, prepareSubtitleFile } from "@/lib/subtitles";
import { createVideoPosterImageFile } from "@/lib/video-poster";
import type { FilmForm } from "./film-story";
import type { Lang } from "./story-form";
import type { StoryEditor } from "./use-story-editor";

/** The film, its poster and its subtitle files: sending them up, and taking them off again. */
export function useFilmFiles(editor: StoryEditor<FilmForm>) {
  const { form, set, upload, uploadPicture, offerUndo, userId, language } = editor;
  const en = language === "en";
  /** How much of the film has gone up, 0–100; null when none is on its way. */
  const [percent, setPercent] = useState<number | null>(null);
  const [makingPoster, setMakingPoster] = useState(false);
  const [subtitlesFor, setSubtitlesFor] = useState<Lang | null>(null);
  /** How many lines each subtitle file sent on this visit has. */
  const [lines, setLines] = useState<Record<string, number>>({});
  /** The film sent on this visit, for a poster made from one of its frames. */
  const [file, setFile] = useState<File | null>(null);

  // A film takes minutes to go up: the form may have moved on by the end.
  const latest = useRef(form);
  latest.current = form;

  // Leaving the editor stops a film that is still going up.
  const sending = useRef<AbortController | null>(null);
  useEffect(() => () => sending.current?.abort(), []);

  // A poster takes a moment to make. One that was asked for before the film
  // or the poster changed again must not land on top of the newer choice.
  const posterTurn = useRef(0);
  const settlePoster = () => {
    posterTurn.current += 1;
    setMakingPoster(false);
  };

  const makePoster = async (film: File) => {
    const turn = ++posterTurn.current;
    setMakingPoster(true);
    const picture = await createVideoPosterImageFile(film, `${crypto.randomUUID()}-poster.jpg`).catch(() => null);
    if (turn !== posterTurn.current) return;
    const url = picture && (await uploadPicture(picture, "stories/posters"));
    if (turn !== posterTurn.current) return;
    setMakingPoster(false);
    if (url) set({ posterUrl: url });
    else if (!picture) toast.warning(en ? "No poster could be made from this film. Please upload one." : "Nu am putut face un afiș din acest film. Te rugăm să încarci unul.");
  };

  const sendFilm = async (film: File) => {
    const stop = new AbortController();
    sending.current = stop;
    setPercent(0);
    const url = await upload(() => uploadUserFile(film, {
      bucket: "articles", kind: "video", userId, subfolder: "stories/videos", onProgress: setPercent, signal: stop.signal,
    }));
    setPercent(null);
    if (!url) return;
    set({ videoUrl: url });
    setFile(film);
    toast.success(en ? "Film uploaded" : "Film încărcat");
    // A poster that is there was chosen for this story: a new cut of the film doesn't replace it.
    if (!latest.current.posterUrl) void makePoster(film);
  };

  const removeFilm = () => {
    const was = form.videoUrl;
    const wasFile = file;
    settlePoster();
    setFile(null);
    set({ videoUrl: "" });
    offerUndo(en ? "Film removed" : "Filmul a fost eliminat", () => {
      set({ videoUrl: was });
      setFile(wasFile);
    });
  };

  const setSubtitles = (lang: Lang, url: string | null) => set((f) => ({ film: { ...f.film, [lang]: url } }));

  /** Reads the file, checks it and turns it into WebVTT, and only then sends it. */
  const sendSubtitles = async (lang: Lang, subtitles: File) => {
    setSubtitlesFor(lang);
    let cues = 0;
    const url = await upload(async () => {
      const { text, legacy } = decodeSubtitleBytes(await subtitles.arrayBuffer());
      const prepared = prepareSubtitleFile(text, subtitles.name, language);
      if (legacy) {
        toast.info(en
          ? "This file was not UTF-8; it was read as Windows-1250 (Central European). Check that ă, â, î, ș, ț look right."
          : "Fișierul nu era UTF-8; a fost citit ca Windows-1250 (Europa Centrală). Verifică dacă ă, â, î, ș, ț arată corect.");
      }
      cues = prepared.cues;
      return uploadSubtitleFile(prepared.vtt, userId);
    });
    setSubtitlesFor(null);
    if (!url) return;
    setLines((l) => ({ ...l, [url]: cues }));
    setSubtitles(lang, url);
    toast.success(en ? `Subtitles uploaded: ${countLabel(cues, "subtitleLine", "en")}` : `Subtitrare încărcată: ${countLabel(cues, "subtitleLine", "ro")}`);
  };

  const removeSubtitles = (lang: Lang) => {
    const was = form.film[lang];
    setSubtitles(lang, null);
    offerUndo(en ? "Subtitles removed" : "Subtitrarea a fost eliminată", () => setSubtitles(lang, was));
  };

  return {
    percent, stopFilm: () => sending.current?.abort(), sendFilm, removeFilm,
    makingPoster, makePosterFromFilm: file ? () => void makePoster(file) : null,
    /** A poster was chosen or removed by hand: one still being made is dropped. */
    setPoster: (posterUrl: string) => { settlePoster(); set({ posterUrl }); },
    subtitlesFor, lines, sendSubtitles, removeSubtitles,
  };
}

export type FilmFiles = ReturnType<typeof useFilmFiles>;
