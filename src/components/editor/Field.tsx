import React from "react";
import { FieldContext } from "@/components/ui/field-context";

/** One titled block of the form. */
export const FormBlock: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const id = React.useId();
  return (
    <section className="ed-block" aria-labelledby={id}>
      <h2 id={id} className="rs-eyebrow">{title}</h2>
      {children}
    </section>
  );
};

const isNativeControl = (node: React.ReactNode): node is React.ReactElement<React.AriaAttributes & { id?: string }> =>
  React.isValidElement(node) && typeof node.type === "string" && ["input", "textarea", "select"].includes(node.type);

/**
 * A label, its control (the first native one among the children, or a Radix
 * select), the small print under it and what is wrong with it. The label,
 * the small print and the error are tied to the control, so they are read
 * out with it.
 */
export const Field: React.FC<{
  label: string;
  /** Read out after the label but not shown: "chapter 2". */
  about?: string;
  /** The form's name for it: the list of problems leads here by it. */
  name?: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
}> = ({ label, about, name, required, hint, error, children }) => {
  const id = React.useId();
  const labelId = `${id}-label`;
  const describedBy = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined;

  let controlId: string | undefined;
  const wired = React.Children.toArray(children).map((child) => {
    if (controlId || !isNativeControl(child)) return child;
    controlId = child.props.id ?? id;
    return React.cloneElement(child, {
      id: controlId,
      ...(describedBy ? { "aria-describedby": describedBy } : {}),
      ...(error ? { "aria-invalid": true } : {}),
      ...(required ? { "aria-required": true } : {}),
    });
  });

  return (
    <div className="ed-field" data-field={name}>
      <label id={labelId} htmlFor={controlId} className="ed-label">
        {label}
        {about && <span className="sr-only">, {about}</span>}
        {required && <span className="ed-required" aria-hidden="true">*</span>}
      </label>
      <FieldContext.Provider value={{ labelId, describedBy, invalid: !!error, required }}>{wired}</FieldContext.Provider>
      {hint && <p id={`${id}-hint`} className="ed-hint">{hint}</p>}
      {error && <p id={`${id}-error`} className="sb-error">{error}</p>}
    </div>
  );
};
