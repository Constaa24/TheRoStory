import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Maximize2, Minimize2, Captions, CaptionsOff } from "lucide-react";
import type { Article } from "@/lib/data/story";
import { storageImage } from "@/lib/image-url";
import { toneFor } from "@/lib/article-utils";
import { CaptionOverlay, ReadAlong, chapterIndexAt, chapterTitle, useActiveCue, useFilmSubtitles } from "@/components/story/FilmReadAlong";
import { PlayerButton, SeekBar, VolumeControl } from "@/components/story/FilmControls";
import { formatClock, type Cue } from "@/lib/subtitles";

type Lang = "en" | "ro";

/** One shared empty list, so a film without subtitles doesn't hand the
 * cue tracker a new array, and new listeners, on every render. */
const NO_CUES: Cue[] = [];

/** How long the controls stay over a playing film once nothing moves. */
const CONTROLS_IDLE_MS = 2800;

// Safari's own names for full screen: a page element on iPad and Mac before
// 16.4, and on an iPhone the video alone, in the phone's own player.
type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitFrame = HTMLDivElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const fullscreenElement = () => document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement ?? null;

/**
 * The film in its frame (the redesign's StoryPage, film): the player, its
 * own captions and chapter marks, then the chapters and the words of the
 * film to read along. The page around it (title, text, margin) is the
 * story page's; the film's length is handed up for the facts beside the
 * title, since it is only known once the video's metadata loads.
 */
export const FilmStage: React.FC<{ article: Article; language: Lang; onDuration?: (seconds: number) => void }> = ({ article, language, onDuration }) => {
  const en = language === "en";
  // A poster can't take a srcset, so its size is chosen once.
  const [posterSurface] = useState<'medium' | 'feature'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(max-width: 700px)').matches ? 'medium' : 'feature'
  );
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // The file could not be played (missing, a format this browser lacks, or
  // a connection that dropped, which is worth trying again).
  const [failed, setFailed] = useState(false);
  const resumeAt = useRef(0);
  const retry = () => {
    const v = videoRef.current;
    if (!v) return;
    setFailed(false);
    resumeAt.current = currentTime;
    v.load();
    v.play().catch(() => { /* a second failure raises the video's own error again */ });
  };

  const onMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    setDuration(v.duration);
    // After a retry, carry on from where the film broke off.
    if (resumeAt.current > 0) { v.currentTime = resumeAt.current; resumeAt.current = 0; }
  };

  useEffect(() => {
    if (duration > 0) onDuration?.(duration);
  }, [duration, onDuration]);

  // The controls fade out over a playing film once nothing moves, and come
  // back with the pointer, a tap or the keyboard. Paused, they always show.
  const [controlsVisible, setControlsVisible] = useState(true);
  const idle = useRef<number | undefined>(undefined);
  const revealControls = useCallback((hideAfter: number = CONTROLS_IDLE_MS) => {
    window.clearTimeout(idle.current);
    setControlsVisible(true);
    if (playing) idle.current = window.setTimeout(() => setControlsVisible(false), hideAfter);
  }, [playing]);
  useEffect(() => {
    revealControls();
    return () => window.clearTimeout(idle.current);
  }, [revealControls]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => { /* refused or interrupted: the reader presses play again */ }); else v.pause();
  };

  // A finger has no way to point first, so a tap on a playing film whose
  // controls are hidden brings them back; it used to stop the film. Noted as
  // the finger goes down: by the time of the click they are already showing.
  const tapReveals = useRef(false);
  const onFilmClick = () => {
    if (tapReveals.current) { tapReveals.current = false; revealControls(); } else togglePlay();
  };

  const seekTo = (time: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = time;
    setCurrentTime(time); // at once, without waiting for the film to say so
  };
  /** From the chapters and the read-along: go there and play. */
  const playFrom = (time: number) => {
    seekTo(time);
    if (videoRef.current?.paused) togglePlay();
  };

  // Subtitles and chapters (migration 20261102140000). Captions are on by
  // default in the page's language, or the other one when that's all there
  // is: the films are narrated, so a reader of the other language needs them.
  const subtitles = useFilmSubtitles(article);
  const subLanguages = (['en', 'ro'] as const).filter((l) => subtitles[l]);
  const [subLangChoice, setSubLangChoice] = useState<Lang | null>(null);
  const subLang: Lang = subLangChoice && subtitles[subLangChoice] ? subLangChoice : (subtitles[language] ? language : subLanguages[0] ?? language);
  const cues = subtitles[subLang]?.cues ?? NO_CUES;
  const [captionsOn, setCaptionsOn] = useState(true);
  const activeCue = useActiveCue(videoRef, cues);
  const chapters = useMemo(() => [...(article.filmChapters ?? [])].sort((a, b) => a.t - b.t), [article.filmChapters]);
  const chapterIndex = chapterIndexAt(chapters, currentTime);
  const currentChapter = chapterTitle(chapters[chapterIndex], language);

  // Full screen takes the whole frame, so these controls, the captions and
  // the chapter marks come along. It used to take the bare <video>, which in
  // Firefox left nothing to press. An iPhone can only show the video itself,
  // in its own player: there the matching <track> carries the captions.
  const [fullscreen, setFullscreen] = useState(false);
  const [phonePlayer, setPhonePlayer] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(!!frameRef.current && fullscreenElement() === frameRef.current);
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onBegin = () => setPhonePlayer(true);
    const onEnd = () => setPhonePlayer(false);
    v.addEventListener('webkitbeginfullscreen', onBegin);
    v.addEventListener('webkitendfullscreen', onEnd);
    return () => {
      v.removeEventListener('webkitbeginfullscreen', onBegin);
      v.removeEventListener('webkitendfullscreen', onEnd);
    };
  }, [article.mediaUrl]);
  useEffect(() => {
    for (const track of Array.from(videoRef.current?.textTracks ?? [])) {
      track.mode = phonePlayer && captionsOn && track.language === subLang ? 'showing' : 'disabled';
    }
  }, [phonePlayer, captionsOn, subLang, subtitles]);

  const toggleFullscreen = () => {
    const frame = frameRef.current as WebkitFrame | null;
    const video = videoRef.current as WebkitVideo | null;
    if (!frame || !video) return;
    if (fullscreenElement()) {
      if (typeof document.exitFullscreen === 'function') document.exitFullscreen().catch(() => {});
      else (document as WebkitDocument).webkitExitFullscreen?.();
      return;
    }
    const inPhonePlayer = () => {
      try { video.webkitEnterFullscreen?.(); } catch { /* not before the film has loaded */ }
    };
    // Android turns a phone on its side for a video in full screen, not for
    // a page element, so ask for it. Leaving full screen lets go again.
    const turnSideways = () => {
      const turn = (screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> } | undefined)?.lock;
      if (video.videoWidth > video.videoHeight) turn?.call(screen.orientation, 'landscape').catch(() => {});
    };
    if (typeof frame.requestFullscreen === 'function') frame.requestFullscreen().then(turnSideways, inPhonePlayer);
    else if (typeof frame.webkitRequestFullscreen === 'function') frame.webkitRequestFullscreen();
    else inPhonePlayer();
  };

  return (
    <section className="ed-container">
      <div
        ref={frameRef}
        className="video-frame"
        data-full={fullscreen || undefined}
        onPointerDownCapture={(e) => { tapReveals.current = e.pointerType !== 'mouse' && playing && !controlsVisible; }}
        onPointerMove={() => revealControls()}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') revealControls(500); }}
      >
        {article.mediaUrl ? (
          <>
            <video
              ref={videoRef}
              src={article.mediaUrl}
              poster={storageImage(article.posterUrl, posterSurface)}
              className="absolute inset-0 w-full h-full object-contain"
              style={{ cursor: controlsVisible ? 'pointer' : 'none' }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={onMetadata}
              onError={() => setFailed(true)}
              // Only the length and first frame until the reader presses
              // play: films are served straight from storage (never through
              // the service worker) and every byte is billed, but the
              // runtime beside the title needs the metadata.
              preload="metadata"
              playsInline
              onClick={onFilmClick}
            >
              {subLanguages.map((l) => (
                <track key={l} kind="subtitles" srcLang={l} label={l === 'en' ? 'English' : 'Română'} src={subtitles[l]!.src} />
              ))}
            </video>
            {failed && (
              <div role="alert" className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-3 p-6 text-center" style={{ background: 'rgba(13,11,8,0.85)', color: '#f4ead7' }}>
                <p className="m-0 font-display italic" style={{ fontSize: 'clamp(16px, 2.4vw, 24px)' }}>
                  {en ? 'The film could not be played.' : 'Filmul nu a putut fi redat.'}
                </p>
                <button type="button" onClick={retry} className="font-ui text-[14px] font-bold cursor-pointer rounded-full" style={{ minHeight: 42, padding: '0 20px', background: 'transparent', border: '1px solid #d9bf8c', color: '#d9bf8c' }}>
                  {en ? 'Try again' : 'Încearcă din nou'}
                </button>
              </div>
            )}
            {captionsOn && (
              <CaptionOverlay cue={activeCue >= 0 ? cues[activeCue] : undefined} lifted={controlsVisible} lang={subLang} />
            )}
            {/* On a phone the player is ~200 px tall, so the round button is
                smaller and sits above the control bar rather than crowding it. */}
            {!playing && !failed && (
              <button
                type="button"
                className="no-print absolute inset-0 grid place-items-center cursor-pointer pb-16 sm:pb-0"
                style={{ background: 'linear-gradient(180deg, rgba(13,11,8,0.1) 40%, rgba(13,11,8,0.7) 100%)', border: 0 }}
                onClick={togglePlay}
                aria-label={en ? 'Play the film' : 'Pornește filmul'}
              >
                <span className="grid place-items-center transition-transform hover:scale-105" style={{ width: 'clamp(60px, 9vw, 104px)', height: 'clamp(60px, 9vw, 104px)', borderRadius: '50%', border: '1px solid rgba(217, 191, 140, 0.8)', background: 'rgba(13, 11, 8, 0.55)', color: '#d9bf8c' }}>
                  <Play className="w-8 h-8" fill="currentColor" aria-hidden="true" />
                </span>
              </button>
            )}
            {/* The controls. On a phone the seek bar has a row of its own:
                sharing one left it 92 px, a few seconds to every pixel. While
                the keyboard is in here they stay. */}
            <div
              className="no-print absolute left-0 right-0 bottom-0 flex flex-wrap sm:flex-nowrap items-center gap-x-1.5 sm:gap-x-4 gap-y-1.5 px-3 sm:px-6 pt-3 pb-1.5 sm:py-5"
              style={{
                background: 'linear-gradient(180deg, transparent, rgba(0,0,0,0.7))',
                color: '#f4ead7',
                opacity: controlsVisible ? 1 : 0,
                pointerEvents: controlsVisible ? 'auto' : 'none',
                transition: 'opacity 0.3s ease',
              }}
              onFocus={(e) => { if (e.target.matches(':focus-visible')) { window.clearTimeout(idle.current); setControlsVisible(true); } }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) revealControls();
              }}
            >
              <PlayerButton onClick={togglePlay} aria-label={playing ? (en ? 'Pause' : 'Pauză') : (en ? 'Play' : 'Pornește')}>
                {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" fill="currentColor" />}
              </PlayerButton>
              <div className="font-ui text-[13px] font-semibold whitespace-nowrap">
                {formatClock(currentTime)} / {formatClock(duration)}
              </div>
              <div className={`${fullscreen ? 'block' : 'hidden md:block'} font-display italic text-[16px] truncate max-w-[200px] pr-1`} style={{ color: '#d9bf8c' }}>
                {currentChapter}
              </div>
              <SeekBar
                className="order-first basis-full mb-1 sm:order-none sm:basis-0 sm:flex-1 sm:min-w-[40px] sm:mb-0"
                time={currentTime}
                duration={duration}
                chapters={chapters}
                chapter={currentChapter}
                language={language}
                onSeek={seekTo}
              />
              <span className="flex-1 sm:hidden" aria-hidden="true" />
              <VolumeControl videoRef={videoRef} language={language} />
              {subLanguages.length > 0 && (
                <PlayerButton
                  onClick={() => setCaptionsOn((on) => !on)}
                  aria-pressed={captionsOn}
                  aria-label={en ? 'Subtitles' : 'Subtitrare'}
                  title={captionsOn
                    ? (en ? `Subtitles on (${subLang === 'en' ? 'English' : 'Romanian'})` : `Subtitrare pornită (${subLang === 'en' ? 'engleză' : 'română'})`)
                    : (en ? 'Subtitles off' : 'Subtitrare oprită')}
                >
                  {captionsOn ? <Captions className="w-5 h-5" /> : <CaptionsOff className="w-5 h-5" />}
                </PlayerButton>
              )}
              <PlayerButton
                onClick={toggleFullscreen}
                aria-label={fullscreen ? (en ? 'Leave full screen' : 'Ieși din ecranul complet') : (en ? 'Full screen' : 'Ecran complet')}
              >
                {fullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
              </PlayerButton>
            </div>
          </>
        ) : (
          <div className="ph w-full h-full" data-tone={toneFor(article.id)} style={{ border: 0 }} />
        )}
      </div>
      {article.mediaUrl && (cues.length > 0 || chapters.length > 0) && (
        <ReadAlong
          cues={cues}
          chapters={chapters}
          active={activeCue}
          playing={playing}
          onSeek={playFrom}
          subLang={subLang}
          languages={subLanguages}
          onSubLang={setSubLangChoice}
          language={language}
          currentChapter={chapterIndex}
        />
      )}
    </section>
  );
};
