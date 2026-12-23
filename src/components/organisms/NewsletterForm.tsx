import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/data/client";
import { isAbortError } from "@/lib/utils";

/**
 * The monthly letter's sign-up: on the home page, and on the confirmation
 * page when a link has expired. Nothing is sent until the address is
 * confirmed from the email this asks for.
 */
export const NewsletterForm: React.FC<{ language: "en" | "ro" }> = ({ language }) => {
  const en = language === "en";
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // honeypot — humans never see it
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const nextRef = useRef<HTMLParagraphElement>(null);
  // The button that sent it is gone: carry on from what to do next.
  useEffect(() => { if (sent) nextRef.current?.focus({ preventScroll: true }); }, [sent]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setProblem("");
    try {
      const { data, error } = await supabase.functions.invoke("newsletter-subscribe", {
        body: { email: trimmed, website, language },
      });
      if (error || !data?.ok) throw error ?? new Error("Subscribe failed");
      setSent(true);
    } catch (err) {
      if (!isAbortError(err)) console.error("Newsletter subscribe failed:", err);
      // Say what the reader can do about it: the function answers 400 for an
      // address it won't take and 429 for too many tries from one place.
      const status = (err as { context?: { status?: number } } | null)?.context?.status;
      setProblem(
        status === 400
          ? (en ? "That email address doesn’t look right. Check it and try again." : "Adresa de email nu pare corectă. Verific-o și încearcă din nou.")
          : status === 429
            ? (en ? "Too many tries for now. Please wait a few minutes." : "Prea multe încercări deocamdată. Așteaptă câteva minute.")
            : (en ? "Could not subscribe right now. Please try again later." : "Abonarea nu a funcționat. Încearcă din nou mai târziu."),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // The form gives way to the next step, said where the reader is looking,
  // and there is nothing left to send twice.
  if (sent) {
    return (
      <p ref={nextRef} tabIndex={-1} className="m-0 font-display italic" style={{ fontSize: 26, lineHeight: 1.3, color: "var(--parchment)", outline: "none" }}>
        {en ? "Almost there — check your inbox to confirm." : "Aproape gata — verifică-ți inboxul pentru confirmare."}
      </p>
    );
  }

  return (
    <form className="flex flex-col gap-2.5 text-left" onSubmit={onSubmit}>
      <div className="sr-only" aria-hidden="true">
        <label htmlFor="nl-website">Website</label>
        <input id="nl-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <label htmlFor="nl-email" style={{ fontFamily: "var(--ui)", fontSize: 13, fontWeight: 600, color: "var(--text-dim)" }}>
        {en ? "Your email address" : "Adresa ta de email"}
      </label>
      <div className="flex flex-wrap gap-2.5">
        <input
          id="nl-email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => { setEmail(e.target.value); setProblem(""); }}
          placeholder={en ? "you@example.com" : "tu@exemplu.ro"}
          aria-invalid={!!problem}
          aria-describedby={problem ? "nl-problem" : undefined}
          className="sb-input"
          style={{ flex: "1 1 240px", width: "auto", minWidth: 0, minHeight: 50, background: "var(--ink-2)" }}
        />
        <button type="submit" className="rs-btn" aria-disabled={isSubmitting || undefined} style={{ minHeight: 50 }}>
          {isSubmitting
            ? (en ? "Sending…" : "Se trimite…")
            : (en ? "Send me the letters" : "Trimite-mi scrisorile")}
        </button>
      </div>
      {problem && <p id="nl-problem" role="alert" className="sb-error">{problem}</p>}
      <p className="m-0 max-w-[560px]" style={{ fontFamily: "var(--ui)", fontSize: 12.5, fontWeight: 500, lineHeight: 1.5, color: "var(--text-mute)" }}>
        {en
          ? "We’ll send a quick confirmation link first. Unsubscribe whenever you like. For readers aged 16 and over. "
          : "Îți trimitem întâi un link de confirmare. Poți renunța oricând. Pentru cititori de peste 16 ani. "}
        <Link to="/privacy" className="rs-underline">{en ? "Privacy" : "Confidențialitate"}</Link>.
      </p>
    </form>
  );
};
