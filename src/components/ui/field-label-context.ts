import { createContext } from "react";

/**
 * The id of the <label> of the Field a control sits in. A Radix select's
 * trigger is a button, not a native control, so the label cannot point at
 * it; the trigger points at the label instead (aria-labelledby).
 */
export const FieldLabelContext = createContext<string | undefined>(undefined);
