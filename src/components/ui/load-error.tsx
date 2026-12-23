import React from "react";
import { AlertCircle } from "lucide-react";
import { useLanguage } from "@/hooks/use-language";

/**
 * What a page shows when its data did not load: what happened, and a way to
 * try again. (An empty grid in its place would say the archive is empty.)
 */
export const LoadError: React.FC<{
  /** Optional override; defaults to a generic "could not load" line. */
  message?: string;
  /** Re-runs the page's loader. Omit to render the message alone. */
  onRetry?: () => void;
}> = ({ message, onRetry }) => {
  const { language } = useLanguage();

  const text =
    message ??
    (language === "en"
      ? "We could not load this right now. It is usually a passing connection problem."
      : "Nu am putut încărca acest conținut acum. De obicei este o problemă temporară de conexiune.");

  return (
    <div
      role="alert"
      className="py-20 text-center flex flex-col items-center gap-6"
    >
      <AlertCircle className="w-8 h-8" style={{ color: "var(--oxblood-2)" }} aria-hidden="true" />
      <p
        className="font-display italic m-0 max-w-[460px]"
        style={{ fontSize: 22, lineHeight: 1.35, color: "var(--parchment)" }}
      >
        {text}
      </p>
      {onRetry && (
        <button type="button" className="sb-btn sb-btn-ghost" onClick={onRetry}>
          {language === "en" ? "Try again" : "Încearcă din nou"}
        </button>
      )}
    </div>
  );
};
