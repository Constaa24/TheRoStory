import React, { useRef, useState } from "react";
import { Loader2, type LucideIcon } from "lucide-react";
import type { Lang } from "./story-form";

const holdsFiles = (e: React.DragEvent): boolean => e.dataTransfer.types.includes("Files");

/**
 * Lets files be dropped on an element: spread `drop` on it, and `over` says
 * when a file hangs above. (EditorFrame catches the drops that miss, or the
 * browser would open the file in place of the editor.)
 */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true) {
  const [over, setOver] = useState(false);
  const hold = (e: React.DragEvent) => {
    if (!enabled || !holdsFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setOver(true);
  };
  return {
    over: over && enabled,
    drop: {
      onDragEnter: hold,
      onDragOver: hold,
      onDragLeave: (e: React.DragEvent<HTMLElement>) => {
        // Moving onto something inside the element is not leaving it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: React.DragEvent) => {
        if (!enabled || !holdsFiles(e)) return;
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      },
    },
  };
}

/** A file picker the caller opens with `open()`; render `input` anywhere. */
export function useFilePicker({ accept, multiple, onFiles }: { accept: string; multiple?: boolean; onFiles: (files: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept={accept}
      multiple={multiple}
      hidden
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        // Emptied, so the same file can be chosen again.
        e.target.value = "";
        if (files.length) onFiles(files);
      }}
    />
  );
  return { input, open: () => ref.current?.click() };
}

/** What an upload on its way shows: how far it is, where that is known, and a way to stop it. */
export type Progress = { text: string; percent?: number; label?: string; onCancel?: () => void };

/** The dashed box: choose a file, or drop one on it. While one goes up it shows how far it is. */
export const DropZone: React.FC<{
  icon: LucideIcon;
  label: string;
  /** The kinds of file and their limit. */
  hint?: string;
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  progress: Progress | null;
  disabled?: boolean;
  className?: string;
  language: Lang;
}> = ({ icon: Icon, label, hint, accept, multiple, onFiles, progress, disabled, className = "", language }) => {
  const en = language === "en";
  const picker = useFilePicker({ accept, multiple, onFiles });
  const { over, drop } = useFileDrop((files) => onFiles(multiple ? files : files.slice(0, 1)), !disabled && !progress);

  if (progress) {
    return (
      <div className={`ed-drop is-busy ${className}`}>
        <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
        <span className="tabular-nums">{progress.text}</span>
        {progress.percent !== undefined && (
          <span className="ed-progress" role="progressbar" aria-label={progress.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
            <span className="sb-fill" style={{ width: `${progress.percent}%` }} />
          </span>
        )}
        {progress.onCancel && (
          <button type="button" className="ed-small" onClick={progress.onCancel}>{en ? "Stop the upload" : "Oprește încărcarea"}</button>
        )}
      </div>
    );
  }
  return (
    <>
      {picker.input}
      <button type="button" className={`ed-drop ${className}`} disabled={disabled} data-over={over ? "" : undefined} onClick={picker.open} {...drop}>
        <Icon className="w-6 h-6" aria-hidden="true" />
        <span className="ed-drop-label">
          {label}
          {/* Only where files can be dragged: there is a mouse. */}
          <span className="ed-drop-mouse">
            {multiple ? (en ? ", or drop them here" : " sau trage fișierele aici") : (en ? ", or drop it here" : " sau trage fișierul aici")}
          </span>
        </span>
        {hint && <span className="ed-hint">{hint}</span>}
      </button>
    </>
  );
};
