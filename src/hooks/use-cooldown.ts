import { useEffect, useState } from "react";

/**
 * A countdown before something can be sent again: the contact form's letter
 * and the sign-in page's emails. Call `start(seconds)` once it was sent;
 * `remaining` ticks down to 0 once per second. Disable the button while
 * `remaining > 0`.
 */
export function useCooldown() {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = window.setTimeout(() => setRemaining((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [remaining]);

  return { remaining, start: setRemaining };
}
