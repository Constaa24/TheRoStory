import React from "react";

/** A section's line while its data is on the way. */
export const DeskLoading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="status" className="m-0 font-display italic" style={{ fontSize: 20, color: "var(--text-dim)" }}>{children}</p>
);

/** The line when the data didn't come: what happened, and another try. */
export const DeskFailed: React.FC<{ language: "en" | "ro"; onRetry: () => void; children: React.ReactNode }> = ({ language, onRetry, children }) => (
  <p role="alert" className="m-0 font-display italic" style={{ fontSize: 20, color: "var(--danger)" }}>
    {children}{" "}
    <button type="button" className="underline not-italic font-ui" style={{ marginLeft: 6, color: "var(--gold)", fontSize: 15, minHeight: 36 }} onClick={onRetry}>
      {language === "en" ? "Try again" : "Încearcă din nou"}
    </button>
  </p>
);

/** What a list says when there is nothing in it. */
export const DeskEmpty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="m-0 text-center font-display italic" style={{ padding: 36, fontSize: 20, color: "var(--text-dim)" }}>{children}</p>
);

/** The heading at the top of a section. */
export const DeskHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="rs-display" style={{ fontSize: 30, lineHeight: 1.15, letterSpacing: 0 }}>{children}</h2>
);
