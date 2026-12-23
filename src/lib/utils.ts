import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; message?: string };
  return (
    err.name === 'AbortError' ||
    err.message?.includes('aborted') === true ||
    err.message === 'signal is aborted without reason'
  );
}

/**
 * Logs an error with a context label, but skips silent abort errors
 * (which fire normally when an in-flight request is replaced by a newer one).
 */
export function logError(context: string, error: unknown): void {
  if (isAbortError(error)) return;
  console.error(`[${context}]`, error);
}

/** For scrolling done from code: CSS can't switch that off for readers who ask for less motion. */
export const scrollBehavior = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/**
 * For a button that can't act just now but will again: while something
 * loads, or at the end of a list. `disabled` would take the keyboard's place
 * away with it; this one stays where it is, looks spent and does nothing.
 */
export const resting = (blocked: boolean, act: () => void) =>
  ({ 'aria-disabled': blocked || undefined, onClick: blocked ? undefined : act }) as const;

/**
 * Serializes a value for safe embedding inside a
 * <script type="application/ld+json"> tag. Escapes `<` so a stray
 * "</script>" or "<!--" in the data (e.g. an article title) can't terminate
 * the script element. This is harmless in the current client-only render
 * (React writes the JSON as a DOM text node) but protects us if the markup
 * is ever server-rendered/prerendered.
 */
export function toJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
