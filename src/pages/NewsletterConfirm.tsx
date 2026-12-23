import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/data/client";
import { useLanguage } from "@/hooks/use-language";
import { AlertCircle, Loader2 } from "lucide-react";
import { PageHead } from "@/components/layout/PageHead";
import { NewsletterForm } from "@/components/organisms/NewsletterForm";

/** "already": opened a second time, or by a mail scanner first. Still good. */
type Outcome = "loading" | "success" | "already" | "invalid" | "expired" | "server";

const WORDS: Record<Outcome, Record<"en" | "ro", { title: string; body: string }>> = {
  loading: {
    en: { title: "", body: "Confirming your subscription…" },
    ro: { title: "", body: "Se confirmă abonarea…" },
  },
  success: {
    en: { title: "You're in!", body: "Your subscription is confirmed. One letter a month, from the road — see you in your inbox." },
    ro: { title: "Gata!", body: "Abonarea ta este confirmată. O scrisoare pe lună, de pe drum — ne vedem în inbox." },
  },
  already: {
    en: { title: "You're in!", body: "Your subscription was already confirmed — there's nothing more to do. See you in your inbox." },
    ro: { title: "Gata!", body: "Abonarea ta era deja confirmată — nu mai e nimic de făcut. Ne vedem în inbox." },
  },
  invalid: {
    en: { title: "This link doesn’t work", body: "It may be cut short, or older than the last email we sent you. You can ask for a new one here." },
    ro: { title: "Linkul nu funcționează", body: "Poate fi incomplet sau mai vechi decât ultimul email pe care ți l-am trimis. Poți cere aici unul nou." },
  },
  expired: {
    en: { title: "This link has expired", body: "Confirmation links work for a week. Leave your address again and we’ll send a fresh one." },
    ro: { title: "Linkul a expirat", body: "Linkurile de confirmare sunt valabile o săptămână. Lasă-ne din nou adresa și îți trimitem unul nou." },
  },
  server: {
    en: { title: "It could not be confirmed", body: "Something went wrong on the way. Your link is still good: try again in a moment." },
    ro: { title: "Nu am putut confirma", body: "Ceva nu a mers pe drum. Linkul tău este încă bun: încearcă din nou peste o clipă." },
  },
};

const NewsletterConfirm: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { language } = useLanguage();
  const en = language === "en";
  const token = searchParams.get("token") || "";
  const [outcome, setOutcome] = useState<Outcome>("loading");

  const confirm = useCallback(async () => {
    if (!token) { setOutcome("invalid"); return; }
    setOutcome("loading");
    try {
      const { data, error } = await supabase.functions.invoke("newsletter-confirm", { body: { token } });
      if (error || !data) setOutcome("server");
      else if (data.ok) setOutcome(data.already === true ? "already" : "success");
      else setOutcome(data.error === "expired" || data.error === "server" ? data.error : "invalid");
    } catch {
      setOutcome("server");
    }
  }, [token]);

  // Once per link, even under StrictMode's double mount in development.
  const handledRef = useRef<string | null>(null);
  useEffect(() => {
    if (handledRef.current === token) return;
    handledRef.current = token;
    void confirm();
  }, [token, confirm]);

  const { title, body } = WORDS[outcome][language];
  const good = outcome === "success" || outcome === "already";

  return (
    <div className="ed-container rs-in flex justify-center items-center" style={{ minHeight: '70vh', paddingTop: 'clamp(56px, 8vw, 120px)', paddingBottom: 48 }}>
      <PageHead
        title={en ? "Newsletter confirmation" : "Confirmare abonare"}
        description={en ? "Confirm your RoStory newsletter subscription." : "Confirmă abonarea la buletinul RoStory."}
        language={language}
      >
        <meta name="robots" content="noindex, nofollow" />
      </PageHead>
      {/* A letter, on dashed-edged paper. */}
      <div className="w-full text-center" style={{ maxWidth: 640, padding: 'clamp(28px, 5vw, 64px)', borderRadius: 28, border: '1.5px dashed var(--gold-deep)', background: 'var(--paper)' }}>
        {/* Always there, so the answer is read out when it comes. */}
        <div role="status">
          {outcome === "loading" ? (
            <div className="flex flex-col items-center gap-[18px] py-8">
              <Loader2 className="h-8 w-8 animate-spin" style={{ color: 'var(--gold)' }} aria-hidden="true" />
              <p className="m-0 font-display italic" style={{ fontSize: 24, color: 'var(--text-dim)' }}>{body}</p>
            </div>
          ) : (
            <>
              {good ? (
                <picture>
                  <source type="image/webp" srcSet="/logo-128.webp" />
                  <img src="/logo-128.png" alt="" width={64} height={64} className="mx-auto mb-5 w-16 h-16 object-contain" />
                </picture>
              ) : (
                <AlertCircle className="mx-auto mb-5 h-10 w-10" style={{ color: 'var(--danger)' }} aria-hidden="true" />
              )}
              <h1 className="rs-display" style={{ margin: '0 0 12px', fontSize: 'clamp(36px, 5vw, 60px)', lineHeight: 1 }}>{title}</h1>
              <p className="m-0 mb-[26px]" style={{ fontSize: 18, lineHeight: 1.6, color: 'var(--text-dim)' }}>{body}</p>
            </>
          )}
        </div>
        {(outcome === "invalid" || outcome === "expired") && <div className="mb-8"><NewsletterForm language={language} /></div>}
        {outcome !== "loading" && (
          <div className="flex flex-wrap justify-center gap-3">
            {outcome === "server" && (
              <button type="button" className="rs-btn" onClick={() => void confirm()}>{en ? "Try again" : "Încearcă din nou"}</button>
            )}
            <Link to="/" className={good ? "rs-btn" : "rs-btn rs-btn-ghost"}>{en ? "To the stories" : "Spre povești"}</Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default NewsletterConfirm;
