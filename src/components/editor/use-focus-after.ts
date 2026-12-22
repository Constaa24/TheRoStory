import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Keeps the keyboard's place in a list whose rows come, go and move: a row
 * that is removed takes the focus with it, and one that is moved drops it.
 * `focusAfter(selector)` puts it on the first match inside `list`, once the
 * change is on the page.
 */
export function useFocusAfter(list: RefObject<HTMLElement | null>): (selector: string) => void {
  const wanted = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!wanted.current) return;
    const target = list.current?.querySelector<HTMLElement>(wanted.current);
    wanted.current = null;
    target?.focus();
  });
  return (selector) => { wanted.current = selector; };
}
