import { useSyncExternalStore } from "react";

/** Live result of a media query. */
export const useMediaQuery = (query: string): boolean =>
  useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );

export const useReducedMotion = (): boolean => useMediaQuery("(prefers-reduced-motion: reduce)");
