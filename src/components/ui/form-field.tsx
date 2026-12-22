import React from "react";
import { FieldLabelContext } from "./field-label-context";

/**
 * Shared building blocks for the three story editors (text / video /
 * carousel). Previously copy-pasted into each editor; extracted so the
 * label-association logic lives in one place.
 */

export const FormBlock: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="flex flex-col gap-4 p-6" style={{ border: '1px solid var(--line-soft)', background: 'var(--paper)', borderRadius: 18 }}>
    <div className="eyebrow">{title}</div>
    {children}
  </div>
);

const isNativeControl = (
  node: React.ReactNode
): node is React.ReactElement<React.AriaAttributes & { id?: string }> =>
  React.isValidElement(node) &&
  typeof node.type === "string" &&
  ["input", "textarea", "select"].includes(node.type);

export const Field: React.FC<{
  label: string;
  required?: boolean;
  compact?: boolean;
  error?: string;
  children: React.ReactNode;
}> = ({ label, required, compact, error, children }) => {
  const reactId = React.useId();
  const labelId = `${reactId}-label`;
  const errorId = `${reactId}-error`;

  // Associate the <label> with its control. Works both for a single native
  // child and for multi-child fields (textarea + character counter): the
  // FIRST native <input>/<textarea>/<select> gets the id. Radix <Select>
  // children are skipped so we never point htmlFor at an id that isn't
  // rendered.
  let controlId: string | undefined;
  const childArray = React.Children.toArray(children);
  const wired = childArray.map((child) => {
    if (controlId === undefined && isNativeControl(child)) {
      controlId = child.props.id ?? reactId;
      return React.cloneElement(child, {
        id: controlId, key: child.key ?? "field-control",
        // The message below is the control's own: read out with it.
        ...(error ? { "aria-invalid": true, "aria-describedby": errorId } : {}),
      });
    }
    return child;
  });

  return (
    <div className={compact ? '' : 'flex flex-col'}>
      <label id={labelId} htmlFor={controlId} style={{ marginBottom: compact ? 4 : 8 }}>
        {label}
        {required && <span style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}
      </label>
      <FieldLabelContext.Provider value={labelId}>{wired}</FieldLabelContext.Provider>
      {error && (
        <p id={errorId} className="sb-error mt-1.5">
          {error}
        </p>
      )}
    </div>
  );
};
