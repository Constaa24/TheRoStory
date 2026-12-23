import React, { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { FilmChapter } from "@/lib/data/story";
import { formatClock } from "@/lib/subtitles";
import { useMediaQuery } from "@/hooks/use-media-query";

type Lang = "en" | "ro";
type Video = React.RefObject<HTMLVideoElement | null>;

/** A round-cornered square of the player's bar. */
export const PlayerButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = "", style, ...props }) => (
  <button
    type="button"
    className={`w-9 h-9 shrink-0 grid place-items-center cursor-pointer ${className}`}
    style={{ background: "transparent", border: 0, color: "inherit", ...style }}
    {...props}
  />
);

/** Seconds an arrow key moves the film. */
const NUDGE = 5;

/**
 * Where the film is, and the way to move through it: click, drag, or the
 * arrow keys (Page Up and Page Down go by chapter, marked on the bar).
 * Pointer capture keeps a drag going when it leaves the thin bar, and
 * touch-action stops the page from scrolling under it.
 */
export const SeekBar: React.FC<{
  time: number;
  duration: number;
  chapters: FilmChapter[];
  chapter: string;
  language: Lang;
  onSeek: (seconds: number) => void;
  className?: string;
}> = ({ time, duration, chapters, chapter, language, onSeek, className = "" }) => {
  const barRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const pct = duration > 0 ? (time / duration) * 100 : 0;

  const seekToClientX = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || !duration) return;
    onSeek(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration);
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!duration) return;
    let to: number | undefined;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") to = Math.min(duration, time + NUDGE);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = Math.max(0, time - NUDGE);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = duration;
    // The next chapter; or back to the start of this one, and from there to
    // the one before it.
    else if (e.key === "PageDown" && chapters.length) to = chapters.find((c) => c.t > time + 0.1)?.t ?? time;
    else if (e.key === "PageUp" && chapters.length) to = [...chapters].reverse().find((c) => c.t < time - 2)?.t ?? 0;
    if (to === undefined) return;
    e.preventDefault();
    onSeek(to);
  };

  return (
    <div
      ref={barRef}
      className={`h-1.5 rounded-full relative cursor-pointer group after:content-[''] after:absolute after:inset-x-0 after:-inset-y-3 ${className}`}
      style={{ background: "rgba(244, 234, 215, 0.25)", touchAction: "none" }}
      onPointerDown={(e) => {
        dragging.current = true;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the drag still works over the bar */ }
        seekToClientX(e.clientX);
      }}
      onPointerMove={(e) => { if (dragging.current) seekToClientX(e.clientX); }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      role="slider"
      tabIndex={0}
      aria-label={language === "en" ? "Seek" : "Derulează"}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration) || 0}
      aria-valuenow={Math.round(time) || 0}
      aria-valuetext={`${formatClock(time)} / ${formatClock(duration)}${chapter ? ` · ${chapter}` : ""}`}
      onKeyDown={onKeyDown}
    >
      <div className="sb-fill absolute left-0 top-0 bottom-0 rounded-full transition-[width] duration-100" style={{ width: `${pct}%`, background: "#c9a96e" }} />
      {duration > 0 && chapters.filter((c) => c.t > 0 && c.t < duration).map((c) => (
        <span
          key={c.t}
          aria-hidden="true"
          className="absolute top-0 bottom-0"
          style={{ left: `${(c.t / duration) * 100}%`, width: 3, marginLeft: -1.5, background: "rgba(13, 11, 8, 0.9)" }}
        />
      ))}
      {/* The handle: under the pointer or the keyboard, and always on a
          touch screen, where there is no pointing first. */}
      <div
        className="sb-fill absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
        style={{ left: `calc(${pct}% - 6px)`, background: "#c9a96e", boxShadow: "0 0 4px rgba(0,0,0,0.4)" }}
      />
    </div>
  );
};

/**
 * Sound. With a mouse, pointing at the button opens the slider and a click
 * mutes. Touch has no pointing, so a tap opens the slider, with its own mute
 * button, and a tap elsewhere closes it; it lies flat there, since a phone's
 * player is too low for an upright one. iPhones and iPads ignore a page's
 * volume (the side buttons are the only control), so they get mute alone.
 */
export const VolumeControl: React.FC<{ videoRef: Video; language: Lang }> = ({ videoRef, language }) => {
  const en = language === "en";
  const isTouch = useMediaQuery("(hover: none)");
  const [fixed] = useState(() => typeof navigator !== "undefined"
    && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)));
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // The slider sits a few pixels above the button, so the pointer leaves
  // both for a moment on its way there: closing waits for it.
  const closing = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closing.current), []);

  useEffect(() => {
    if (!open || !isTouch) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, isTouch]);

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };
  const onSlide = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const to = parseFloat(e.target.value);
    v.volume = to;
    v.muted = to === 0;
    setVolume(to);
    setMuted(v.muted);
  };

  const opensOnTap = isTouch && !fixed;
  const pointing = !isTouch && !fixed;
  const muteLabel = muted ? (en ? "Unmute" : "Pornește sunetul") : (en ? "Mute" : "Oprește sunetul");
  const silent = muted || volume === 0;

  return (
    <div
      ref={rootRef}
      className="relative"
      onMouseEnter={pointing ? () => { window.clearTimeout(closing.current); setOpen(true); } : undefined}
      onMouseLeave={pointing ? () => { closing.current = window.setTimeout(() => setOpen(false), 200); } : undefined}
    >
      <PlayerButton
        onClick={opensOnTap ? () => setOpen((o) => !o) : toggleMute}
        aria-label={opensOnTap ? (en ? "Volume" : "Volum") : muteLabel}
        aria-expanded={opensOnTap ? open : undefined}
      >
        {silent ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
      </PlayerButton>
      {open && !fixed && (
        <div
          className={`absolute z-10 bottom-full mb-2 rounded-xl flex items-center gap-2 ${isTouch ? "right-0 pl-1 pr-4 py-1" : "left-1/2 -translate-x-1/2 px-3 py-3"}`}
          style={{ background: "rgba(13,11,8,0.88)", backdropFilter: "blur(10px)", border: "1px solid rgba(201,169,110,0.3)" }}
        >
          {isTouch && (
            <PlayerButton onClick={toggleMute} aria-label={muteLabel}>
              {silent ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </PlayerButton>
          )}
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={muted ? 0 : volume}
            onChange={onSlide}
            style={{
              accentColor: "#c9a96e", cursor: "pointer",
              ...(isTouch ? { width: 120, height: 36 } : { writingMode: "vertical-lr", direction: "rtl", width: 4, height: 80 }),
            }}
            aria-label={en ? "Volume" : "Volum"}
          />
        </div>
      )}
    </div>
  );
};
