import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';

/**
 * A button-and-popover pair. Opening moves focus to the pressed option (or
 * the first one); Escape, a click outside, or focus leaving closes it.
 * Because opening one popover moves focus out of any other, at most one is
 * ever open. Give the popover a tabIndex: in Safari it then takes the focus a
 * tapped option doesn't, and Escape goes on working. Escape is marked
 * handled (preventDefault) so the page's own Escape — which clears the
 * selection — leaves it alone.
 */
export const usePopover = () => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const pop = popRef.current;
    if (pop) {
      // Keep the popover on screen: a dropdown near the right edge of a
      // phone shifts left instead of overflowing the page.
      pop.style.left = '';
      if (!pop.dataset.anchor) {
        const over = pop.getBoundingClientRect().right - (document.documentElement.clientWidth - 12);
        if (over > 0) pop.style.left = `${-over}px`;
      }
      const first = pop.querySelector<HTMLElement>('[aria-pressed="true"]') ?? pop.querySelector<HTMLElement>('button');
      first?.focus({ preventScroll: true });
    }
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    // Safari gives a tapped button no focus: it goes to whatever around the
    // button takes it (the map, the page). That isn't the reader leaving, and
    // closing here would lose the tap that is still under way.
    const focusLeft = (e: Event) => {
      if (!(e.target as Node).contains(popRef.current)) outside(e);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', focusLeft);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', focusLeft);
    };
  }, [open]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== 'Escape' || !open) return;
      e.preventDefault();
      close(true);
    },
    [open, close]
  );

  return { open, toggle: () => setOpen((o) => !o), close, btnRef, popRef, onKeyDown };
};
