import { createContext } from "react";

/**
 * What a control needs to know about the Field it sits in. A native input
 * gets these as attributes from the Field itself. A Radix select's trigger
 * is a button that no label can point at, so it reads them from here.
 */
export type FieldState = {
  labelId: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
};

export const FieldContext = createContext<FieldState | null>(null);
