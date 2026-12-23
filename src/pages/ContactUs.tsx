import React from "react";
import { Link } from "react-router-dom";
import { Motif, Rosette } from "@/components/story/Ornaments";
import { useLanguage } from "@/hooks/use-language";
import { useAuth } from "@/hooks/use-auth";
import { useCooldown } from "@/hooks/use-cooldown";
import { sendContactMessage } from "@/lib/data/contact";
import { Loader2, Send } from "lucide-react";
import { PageHead } from "@/components/layout/PageHead";

const COOLDOWN_SECONDS = 30;

// Mirrors the edge function's email check (contact-email/index.ts).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Language-independent subject keys — the localized label is resolved at
// send time, so switching language mid-form can't strand the <select> on a
// value that no longer matches any option.
const SUBJECTS = [
  { key: "pitch", en: "Pitch a story", ro: "Propune o poveste" },
  { key: "press", en: "Press request", ro: "Cerere presă" },
  { key: "correction", en: "Correction", ro: "Corectură" },
  { key: "general", en: "General", ro: "General" },
] as const;

type SubjectKey = (typeof SUBJECTS)[number]["key"];
type FieldErrors = { name?: string; email?: string; message?: string };
type Letter = { name: string; email: string; subject: SubjectKey; message: string };

const BLANK: Letter = { name: "", email: "", subject: "pitch", message: "" };

/**
 * The letter being written, kept while the reader looks at another page (the
 * privacy policy is linked from the form itself). In memory only: closing or
 * reloading the page forgets it, and it is given back to the same person
 * alone, so signing out on a shared computer doesn't leave it behind.
 */
let kept: { who: string | null; letter: Letter } | null = null;

/** The stamp in the corner of the letter. */
const Stamp: React.FC = () => (
  <div aria-hidden="true" className="absolute grid place-items-center" style={{ top: 22, right: 22, width: 74, height: 88, border: '1.5px dashed var(--gold-deep)', borderRadius: 8, transform: 'rotate(4deg)' }}>
    <picture>
      <source type="image/webp" srcSet="/logo-128.webp" />
      <img src="/logo-128.png" alt="" width={46} height={46} className="w-[46px] h-[46px] object-contain" style={{ opacity: 0.9 }} />
    </picture>
  </div>
);

const PAPER: React.CSSProperties = { background: 'var(--paper)', border: '1px solid var(--line)', borderRadius: 28, padding: 'clamp(28px, 4vw, 56px)', boxShadow: 'var(--shadow-soft)' };
const GREETING: React.CSSProperties = { fontSize: 'clamp(28px, 8vw, 34px)', lineHeight: 1.2, color: 'var(--parchment)' };

const ContactUs: React.FC = () => {
  const { t, language } = useLanguage();
  const en = language === 'en';
  const { user } = useAuth();
  const who = user?.id ?? null;
  const writer = React.useRef(who);
  const [letter, setLetter] = React.useState<Letter>(() => (kept && kept.who === who ? kept.letter : BLANK));
  const { name, email, subject, message } = letter;
  const [website, setWebsite] = React.useState(""); // honeypot — humans never see it
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [problem, setProblem] = React.useState("");
  // Where the answer will go, once the letter is on its way.
  const [sentFrom, setSentFrom] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const { remaining: cooldownRemaining, start: setCooldownRemaining } = useCooldown();
  const sentRef = React.useRef<HTMLHeadingElement>(null);

  const write = (part: Partial<Letter>) => setLetter((prev) => ({ ...prev, ...part }));

  React.useEffect(() => {
    if (writer.current && writer.current !== who) {
      // Signed out with the form open: the letter was theirs.
      kept = null;
      setLetter(BLANK);
    } else {
      kept = { who, letter };
    }
    writer.current = who;
  }, [who, letter]);
  // The button that sent it is gone: carry on reading from the answer.
  React.useEffect(() => { if (sentFrom) sentRef.current?.focus(); }, [sentFrom]);

  // The edge function checks the same (contact-email/index.ts).
  const validate = (): FieldErrors => {
    const errs: FieldErrors = {};
    if (name.trim().length < 2) errs.name = t("contact.validation.name");
    if (!EMAIL_RE.test(email.trim())) errs.email = t("contact.validation.email");
    const trimmed = message.trim();
    if (trimmed.length < 10 || trimmed.length > 5000) errs.message = t("contact.validation.message");
    return errs;
  };

  const clearError = (field: keyof FieldErrors) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (errs.name || errs.email || errs.message) {
      // Take the reader to the first thing to put right (top to bottom: letter, name, address).
      const first = errs.message ? "contact-message" : errs.name ? "contact-name" : "contact-email";
      document.getElementById(first)?.focus();
      return;
    }
    if (isSubmitting || cooldownRemaining > 0) return;

    setIsSubmitting(true);
    setProblem("");
    try {
      const subjectLabel = SUBJECTS.find((s) => s.key === subject)?.[language] ?? subject;
      const result = await sendContactMessage({ name: name.trim(), email: email.trim(), subject: subjectLabel, message: message.trim(), website });
      if (result.ok) {
        setSentFrom(email.trim());
        setLetter(BLANK);
        setWebsite("");
        setCooldownRemaining(COOLDOWN_SECONDS);
        return;
      }

      setProblem(
        result.status === 429
          ? (en ? "Too many messages sent recently. Your letter is still here: please send it a little later." : "Prea multe mesaje trimise recent. Scrisoarea ta e încă aici: trimite-o puțin mai târziu.")
          : result.status === 400
            ? (en ? "The letter was not accepted. Check your name, address and message, then send it again." : "Scrisoarea nu a fost acceptată. Verifică numele, adresa și mesajul, apoi trimite-o din nou.")
            : t("contact.error"),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || cooldownRemaining > 0;
  const fieldError = (id: string, text?: string) =>
    text ? <p id={id} role="alert" className="sb-error">{text}</p> : null;
  const SOCIALS = [
    { label: 'Instagram', href: 'https://www.instagram.com/therostory' },
    { label: 'TikTok', href: 'https://www.tiktok.com/@therostory' },
    { label: 'YouTube', href: 'https://www.youtube.com/@therostory' },
  ];

  return (
    <div className="rs-in">
      <PageHead title={t("contact.title")} description={t("contact.subtitle")} language={language} />

      <section className="ed-container" style={{ paddingTop: 'clamp(40px, 6vw, 80px)' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-12 lg:gap-[clamp(40px,5vw,88px)] items-start">
          <div className="flex flex-col gap-7">
            <div>
              <p className="rs-eyebrow" style={{ marginBottom: 14 }}>{t("contact.title")}</p>
              <h1 className="rs-display" style={{ margin: '0 0 18px', fontSize: 'clamp(54px, 6.4vw, 96px)', lineHeight: 0.94 }}>{en ? 'Write to us.' : 'Scrie-ne.'}</h1>
              <p className="m-0" style={{ fontSize: 19, lineHeight: 1.6, color: 'var(--text-dim)' }}>
                {en
                  ? "Whether it's press, partnerships, corrections, or an old letter you'd like to share, we'd be glad to hear from you."
                  : 'Fie că este vorba de presă, parteneriate, corecturi sau o scrisoare veche pe care doriți să o împărtășiți, ne-ar face plăcere să ne scrieți.'}
              </p>
            </div>
            <div style={{ padding: 22, border: '1px solid var(--line)', borderRadius: 20 }}>
              <div className="flex items-center gap-3 mb-1.5">
                <Rosette size="sm" />
                <p className="m-0 font-display" style={{ fontSize: 24, color: 'var(--parchment)' }}>{en ? 'Pitching a story?' : 'Propui o poveste?'}</p>
              </div>
              <p className="m-0" style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text-dim)' }}>
                {en
                  ? 'Tell us where it happens and, if you know, when. That’s what puts a story on the map.'
                  : 'Spune-ne unde se petrece și, dacă știi, când. Asta pune o poveste pe hartă.'}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <p className="m-0" style={{ fontFamily: 'var(--ui)', fontSize: 12, fontWeight: 700, color: 'var(--text-dim)' }}>{en ? 'Or write directly' : 'Sau scrie direct'}</p>
              <a href="mailto:support@therostory.com" className="rs-underline font-display text-[28px] break-words" style={{ textUnderlineOffset: 6, textDecorationThickness: 1 }}>
                support@therostory.com
              </a>
            </div>
            <div className="flex flex-col gap-3">
              <p className="m-0" style={{ fontFamily: 'var(--ui)', fontSize: 12, fontWeight: 700, color: 'var(--text-dim)' }}>{en ? 'Or find us where we post the field notes' : 'Sau găsește-ne acolo unde publicăm notele de teren'}</p>
              <div className="flex flex-wrap gap-2.5">
                {SOCIALS.map((s) => (
                  <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="rs-btn rs-btn-ghost" style={{ minHeight: 44 }}>{s.label}</a>
                ))}
              </div>
            </div>
            <figure className="m-0 hidden lg:block max-w-[380px]" style={{ padding: 8, border: '1px solid var(--line)', borderRadius: '50% 50% 20px 20px / 22% 22% 20px 20px' }}>
              <div>
                <div className="relative overflow-hidden" style={{ aspectRatio: '4 / 3.4', borderRadius: '50% 50% 14px 14px / 18% 18% 14px 14px', background: 'var(--paper)' }}>
                  <picture>
                    <source type="image/avif" srcSet="/bucharest_reading_room.avif" />
                    <source type="image/webp" srcSet="/bucharest_reading_room.webp" />
                    <img
                      src="/bucharest_reading_room.jpg"
                      alt=""
                      width={1024}
                      height={1024}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  </picture>
                </div>
              </div>
              <figcaption style={{ padding: '10px 6px 2px', fontFamily: 'var(--ui)', fontSize: 12, color: 'var(--text-mute)' }}>
                {en ? 'A reading room, imagined with AI' : 'O sală de lectură, imaginată cu AI'}
              </figcaption>
            </figure>
          </div>

          {sentFrom ? (
            <div className="relative grid gap-5 justify-items-start" style={PAPER}>
              <Motif className="absolute" style={{ left: 32, right: 32, top: 0, transform: 'translateY(-50%)', opacity: 0.45 }} />
              <Stamp />
              <h2 ref={sentRef} tabIndex={-1} className="font-display italic m-0 pr-[88px] font-normal" style={{ ...GREETING, outline: 'none' }}>
                {en ? 'Your letter is on its way.' : 'Scrisoarea ta a plecat.'}
              </h2>
              <p className="m-0 min-w-0 max-w-full [overflow-wrap:anywhere]" style={{ fontSize: 19, lineHeight: 1.6, color: 'var(--text-dim)' }}>
                {en ? 'Thank you for writing. We’ll write back to ' : 'Îți mulțumim că ne-ai scris. Îți răspundem la '}
                <span style={{ color: 'var(--parchment)' }}>{sentFrom}</span>.
              </p>
              <button type="button" className="rs-btn rs-btn-ghost" onClick={() => setSentFrom(null)}>
                {en ? 'Write another letter' : 'Scrie altă scrisoare'}
              </button>
            </div>
          ) : (
          /* The form is a letter: greeting, subject, the letter, signature. */
          <form onSubmit={onSubmit} noValidate className="relative grid gap-[22px]" style={PAPER}>
            {/* A band of cross-stitch along the letter's top edge. */}
            <Motif className="absolute" style={{ left: 32, right: 32, top: 0, transform: 'translateY(-50%)', opacity: 0.45 }} />
            <Stamp />
            <p className="font-display italic m-0 pr-[72px] sm:pr-20" style={GREETING}>
              {en ? 'Dear RoStory,' : 'Dragă RoStory,'}
            </p>

            <div className="sr-only" aria-hidden="true">
              <label htmlFor="website">Website</label>
              <input
                id="website"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            {/* Real radio buttons, drawn as chips: the arrow keys and screen
                readers treat them as the one choice they are. */}
            <fieldset className="m-0 p-0 border-0 grid gap-2">
              <legend className="rs-field-label" style={{ marginBottom: 8 }}>{en ? 'What is it about?' : 'Despre ce este vorba?'}</legend>
              <div className="flex flex-wrap gap-2">
                {SUBJECTS.map((s) => (
                  <label key={s.key} className="rs-radio-chip">
                    <input type="radio" name="contact-subject" value={s.key} checked={subject === s.key} onChange={() => write({ subject: s.key })} />
                    <span className="rs-radio-face">{s[language]}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="sb-field">
              <label htmlFor="contact-message" className="rs-field-label">{en ? 'Your letter' : 'Scrisoarea ta'}</label>
              <textarea
                id="contact-message"
                className="rs-lined"
                rows={7}
                placeholder={t('contact.messagePlaceholder')}
                value={message}
                onChange={(e) => { write({ message: e.target.value }); clearError('message'); }}
                maxLength={5000}
                aria-invalid={!!errors.message}
                aria-describedby={errors.message ? 'contact-message-error' : 'contact-message-hint'}
                style={errors.message ? { borderBottomColor: 'var(--oxblood-2)' } : undefined}
              />
              {fieldError('contact-message-error', errors.message) ?? (
                <p id="contact-message-hint" className="sb-meta">
                  {en ? 'At least 10 characters, at most 5,000.' : 'Cel puțin 10 caractere, cel mult 5.000.'}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="sb-field content-start">
                <label htmlFor="contact-name" className="rs-field-label">{en ? 'Signed,' : 'Cu drag,'}<span className="sr-only"> {en ? 'your name' : 'numele tău'}</span></label>
                <input
                  id="contact-name"
                  className="sb-input"
                  type="text"
                  autoComplete="name"
                  placeholder={t('contact.namePlaceholder')}
                  value={name}
                  onChange={(e) => { write({ name: e.target.value }); clearError('name'); }}
                  maxLength={200}
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? 'contact-name-error' : undefined}
                  style={errors.name ? { borderColor: 'var(--oxblood-2)' } : undefined}
                />
                {fieldError('contact-name-error', errors.name)}
              </div>
              <div className="sb-field content-start">
                <label htmlFor="contact-email" className="rs-field-label">{en ? 'Where we can write back' : 'Unde îți putem răspunde'}</label>
                <input
                  id="contact-email"
                  className="sb-input"
                  type="email"
                  autoComplete="email"
                  placeholder={t('contact.emailPlaceholder')}
                  value={email}
                  onChange={(e) => { write({ email: e.target.value }); clearError('email'); }}
                  maxLength={254}
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? 'contact-email-error' : undefined}
                  style={errors.email ? { borderColor: 'var(--oxblood-2)' } : undefined}
                />
                {fieldError('contact-email-error', errors.email)}
              </div>
            </div>

            {problem && <p role="alert" className="sb-error">{problem}</p>}
            <div className="flex flex-wrap justify-between items-center gap-4 mt-2">
              <p className="m-0 max-w-[340px]" style={{ fontFamily: 'var(--ui)', fontSize: 12, color: 'var(--text-mute)' }}>
                {en
                  ? 'We use your letter and email only to reply. See our '
                  : 'Folosim scrisoarea și adresa ta doar pentru a-ți răspunde. Vezi '}
                <Link to="/privacy" className="rs-underline">
                  {en ? 'Privacy Policy' : 'Politica de confidențialitate'}
                </Link>.
              </p>
              <button type="submit" className="rs-btn" style={{ minHeight: 50 }} aria-disabled={busy || undefined}>
                {isSubmitting
                  ? <Loader2 className="sb-ico animate-spin" aria-hidden="true" />
                  : null}
                {cooldownRemaining > 0
                  ? (en ? `Wait ${cooldownRemaining}s` : `Așteaptă ${cooldownRemaining}s`)
                  : (en ? 'Send the letter' : 'Trimite scrisoarea')}
                {!isSubmitting && cooldownRemaining === 0 && <Send className="sb-ico" aria-hidden="true" />}
              </button>
            </div>
          </form>
          )}
        </div>
      </section>
    </div>
  );
};

export default ContactUs;
