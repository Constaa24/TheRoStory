import React from "react";
import { Eye } from "lucide-react";
import { previewKey, previewPath } from "@/lib/story-draft";
import type { StoryEditor } from "./use-story-editor";

/**
 * Offers back the unsaved copy an earlier visit left in this browser (see
 * use-story-draft). When the story was saved again after those changes, it
 * says so: saving the copy would replace that newer version.
 */
export const DraftOfferBanner: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { offer, restoreOffer, discardOffer, language } }) => {
  if (!offer) return null;
  const en = language === "en";
  const when = new Date(offer.savedAt).toLocaleString(en ? "en-GB" : "ro-RO", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  return (
    <section className="rs-draft-offer" aria-label={en ? "Unsaved changes" : "Modificări nesalvate"}>
      <p className="m-0">
        <strong style={{ color: "var(--parchment)" }}>{en ? `Unsaved changes from ${when}` : `Modificări nesalvate din ${when}`}</strong>
        {en ? ", kept in this browser." : ", păstrate în acest browser."}
        {offer.savedSince && (en
          ? " The story was saved again after them: saving them now would replace that newer version."
          : " Povestea a fost salvată din nou după ele: dacă le salvezi acum, înlocuiesc versiunea mai nouă.")}
      </p>
      <div className="ed-row">
        <button type="button" className="ed-small is-main" onClick={restoreOffer}>{en ? "Restore them" : "Restaurează-le"}</button>
        <button type="button" className="ed-small" onClick={discardOffer}>{en ? "Discard" : "Renunță la ele"}</button>
      </div>
    </section>
  );
};

/**
 * Opens the story as readers will see it, unsaved changes included, in a
 * tab of its own that follows the editor as it changes (pages/StoryPreview).
 * The same tab is reused for the same story.
 */
export const PreviewLink: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { kind, previewId, language } }) => {
  const label = language === "en" ? "Preview" : "Previzualizare";
  return (
    <a
      href={previewPath(kind, previewId)}
      target={`rostory-preview-${previewKey(kind, previewId)}`}
      aria-label={`${label} ${language === "en" ? "(opens in a new tab)" : "(se deschide într-o filă nouă)"}`}
      title={label}
      className="ed-bar-link"
    >
      <Eye className="w-4 h-4" aria-hidden="true" />
      {/* On a phone the eye alone, so Save keeps its one line. */}
      <span className="hidden sm:inline">{label}</span>
    </a>
  );
};
