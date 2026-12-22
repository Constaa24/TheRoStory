import { useCallback, useEffect, useRef } from "react";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes";

/** The open form's check, for whoever is about to take it off the screen. */
let openForm: (() => boolean) | null = null;

/**
 * For the desk's small forms: asks before anything throws away what was
 * typed. The returned function is called by the form's own buttons (true:
 * go ahead); closing the browser tab and changing desk section ask as well.
 */
export function useDiscardGuard(dirty: boolean, question: string): () => boolean {
  useUnsavedChangesWarning(dirty);
  const now = useRef({ dirty, question });
  now.current = { dirty, question };
  const mayDiscard = useCallback(() => !now.current.dirty || window.confirm(now.current.question), []);
  useEffect(() => {
    openForm = mayDiscard;
    return () => { if (openForm === mayDiscard) openForm = null; };
  }, [mayDiscard]);
  return mayDiscard;
}

/** Whether the desk may leave the section that is open now. */
export const mayLeaveSection = (): boolean => openForm?.() ?? true;
