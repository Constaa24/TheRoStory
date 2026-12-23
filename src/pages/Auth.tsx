import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, Loader2, Lock, Mail, User, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useCooldown } from "@/hooks/use-cooldown";
import { useLanguage } from "@/hooks/use-language";
import { takeReturnPath } from "@/lib/return-path";
import { cn, resting } from "@/lib/utils";
import { PageHead } from "@/components/layout/PageHead";
import { Rosette, Thread } from "@/components/story/Ornaments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const GoogleIcon: React.FC = () => (
  <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
    <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
    <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
    <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
  </svg>
);

// The storybook's button voices, applied over the shared Button's defaults
// (cn merges them, so these win over the variant classes).
const PRIMARY = "w-full rounded-full h-12 font-ui font-semibold text-[15px] bg-[color:var(--gold)] text-[color:var(--on-gold)] hover:bg-[color:var(--gold-2)]";
const GHOST = "w-full rounded-full h-12 font-ui font-semibold text-[15px] border border-[color:var(--line)] bg-transparent text-[color:var(--parchment)] hover:bg-[color:var(--glow)] hover:text-[color:var(--parchment)]";
const QUIET = "w-full rounded-full h-11 font-display italic text-[19px] text-[color:var(--gold)] hover:bg-transparent hover:text-[color:var(--gold-2)]";
const LEDE = "m-0 text-[17px] leading-relaxed text-[color:var(--text-dim)] [overflow-wrap:anywhere]";
const HINT = "m-0 font-ui text-[13px] leading-relaxed text-[color:var(--text-mute)]";

/** The title of the view on show. The button that led there is gone, so the keyboard carries on from here. */
const TITLE = { id: "auth-title", tabIndex: -1 } as const;

/** Every view of this page: a citadel at sunset in an arch, its line written on the sky, beside the form. */
const AuthFrame: React.FC<{ language: "en" | "ro"; children: React.ReactNode }> = ({ language, children }) => (
  <div className="ed-container rs-in" style={{ paddingTop: "clamp(40px, 6vw, 72px)", paddingBottom: "clamp(32px, 5vw, 64px)" }}>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-[clamp(40px,5vw,88px)] items-center min-h-[70vh]">
      <figure className="rs-arch-frame m-0 w-full max-w-[520px] justify-self-center hidden lg:block">
        <div className="relative overflow-hidden" style={{ aspectRatio: "4 / 4.8", borderRadius: "50% 50% 14px 14px / 30% 30% 14px 14px", background: "var(--paper)" }}>
          <picture>
            <source type="image/avif" srcSet="/hero/sign-in-citadel-560.avif 560w, /hero/sign-in-citadel.avif 1120w" sizes="498px" />
            <source type="image/webp" srcSet="/hero/sign-in-citadel-560.webp 560w, /hero/sign-in-citadel.webp 1120w" sizes="498px" />
            <img src="/hero/sign-in-citadel.jpg" alt="" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
          </picture>
          {/* The line sits in the open sky, left of the tower: at the foot of
              the picture it would cover the rider. */}
          <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(13, 11, 8, 0.5) 0%, rgba(13, 11, 8, 0.32) 28%, rgba(13, 11, 8, 0) 46%)" }} />
          <figcaption className="absolute inset-x-0 mx-auto text-center font-display italic" style={{ top: "12%", width: "58%", fontSize: 25, lineHeight: 1.3, color: "#f4ead7", textWrap: "balance" }}>
            {language === "en"
              ? "Save the stories you love, and leave notes for other readers."
              : "Păstrează poveștile dragi și lasă note pentru alți cititori."}
          </figcaption>
        </div>
      </figure>
      <div className="w-full flex justify-center lg:justify-start">
        <div className="max-w-md w-full grid grid-cols-1 gap-7">{children}</div>
      </div>
    </div>
  </div>
);

const Head: React.FC<{ eyebrow: string; title: string; children?: React.ReactNode }> = ({ eyebrow, title, children }) => (
  <header className="grid grid-cols-1 gap-3">
    <Rosette size="sm" className="mb-1 justify-self-start" />
    <p className="rs-eyebrow">{eyebrow}</p>
    <h1 {...TITLE} className="rs-display" style={{ fontSize: "clamp(36px, 4.2vw, 56px)", lineHeight: 1.02, outline: "none" }}>{title}</h1>
    {children && <p className={LEDE}>{children}</p>}
  </header>
);

type FieldProps = Omit<React.ComponentProps<"input">, "onChange"> & { id: string; label: string; icon: LucideIcon; hint?: string; onChange: (value: string) => void };

/** A label, its field with an icon in it, and what the field needs, if it needs saying. */
const Field: React.FC<FieldProps> = ({ id, label, icon: Icon, hint, className, onChange, children, ...input }) => (
  <div className="space-y-2">
    <label className="rs-field-label" htmlFor={id}>{label}</label>
    <div className="relative">
      <Icon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
      <Input id={id} required className={cn("pl-10 h-[50px]", className)} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.value)} {...input} />
      {children}
    </div>
    {hint && <p id={`${id}-hint`} className={HINT}>{hint}</p>}
  </div>
);

const EmailField: React.FC<{ id: string; value: string; onChange: (value: string) => void }> = (props) => (
  <Field label="Email" icon={Mail} type="email" autoComplete="email" placeholder="email@example.com" maxLength={254} {...props} />
);

/** Each password can be shown on its own: one switch for all would reveal the others too. */
const PasswordField: React.FC<{ id: string; label: string; isNew?: boolean; value: string; onChange: (value: string) => void }> = ({ isNew, ...props }) => {
  const { t } = useLanguage();
  const [shown, setShown] = useState(false);
  return (
    <Field icon={Lock} type={shown ? "text" : "password"} autoComplete={isNew ? "new-password" : "current-password"} className="pr-12"
      minLength={isNew ? 8 : undefined} maxLength={72} hint={isNew ? t("auth.passwordHint") : undefined} {...props}>
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? t("auth.hidePassword") : t("auth.showPassword")}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 h-10 w-10 grid place-items-center rounded-full text-muted-foreground hover:text-[color:var(--gold)] transition-colors"
      >
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </Field>
  );
};

/** The label stays while it works, so the button never loses its name; `run` ignores a second press. */
const Submit: React.FC<{ busy: boolean; children: React.ReactNode }> = ({ busy, children }) => (
  <Button type="submit" className={PRIMARY} aria-disabled={busy || undefined}>
    {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
    {children}
  </Button>
);

const Problem: React.FC<{ children: string | null }> = ({ children }) =>
  children ? <p role="alert" className="m-0 font-ui text-[14px] leading-relaxed" style={{ color: "var(--danger)" }}>{children}</p> : null;

// Once a reader is signed in the form has nothing left to do: take them back
// to the page that sent them here (kept by rememberReturnPath), else home.
// This one place decides, so a redirect and a handler can't override each other.
const ReturnAfterSignIn: React.FC = () => {
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    navigate(takeReturnPath() ?? "/", { replace: true });
  }, [navigate]);
  return null;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "").toLowerCase();

// Supabase's rate-limit errors carry exact timings ("you can only request
// this after 47 seconds"), which both tell how the limits work and read
// badly: the page says it in its own words.
const isRateLimitError = (error: unknown): boolean =>
  /security purposes|rate limit|too many/.test(messageOf(error));

// Supabase refuses short passwords and ones known from leaks.
const isWeakPasswordError = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === "weak_password" || /weak|easy to guess|pwned|leaked/.test(messageOf(error));

// It also counts bytes, not letters: "ă" is two of the 72.
const isTooLong = (password: string): boolean => new TextEncoder().encode(password).length > 72;

/** Why an email was sent, or needs to be: it decides what the "check your email" view says. */
type Awaiting = "signup" | "unconfirmed-login" | "reset";

const Auth: React.FC = () => {
  const {
    signIn,
    signUp,
    signInWithGoogle,
    sendPasswordReset,
    confirmPasswordReset,
    sendVerification,
    user,
    isRecoveryMode,
    exitRecoveryMode,
    isLoading: authLoading,
  } = useAuth();
  const { t, language } = useLanguage();
  const en = language === "en";
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const isResetPasswordPath = location.pathname === "/reset-password";
  const isResetMode = searchParams.get("mode") === "reset";

  const [isLoading, setIsLoading] = useState(false);
  // What went wrong, said in the form: a toast is gone before it is acted on.
  const [problem, setProblem] = useState<string | null>(null);
  const [awaiting, setAwaiting] = useState<Awaiting | null>(null);
  const { remaining: resendIn, start: startResendWait } = useCooldown();
  const [activeTab, setActiveTab] = useState(searchParams.get("mode") === "signup" ? "signup" : "login");
  const [view, setView] = useState<"auth" | "forgot-password" | "reset-password">(
    (isResetPasswordPath || isResetMode) ? "reset-password" : "auth"
  );

  // Keep tab/view in sync when the URL changes mid-mount (e.g. user clicks a
  // /auth?mode=signup link from elsewhere in the app while Auth is already
  // mounted). Without this the page would silently keep its initial tab.
  useEffect(() => {
    const mode = searchParams.get("mode");
    if (mode === "signup") setActiveTab("signup");
    else if (mode === "login") setActiveTab("login");
  }, [searchParams]);

  useEffect(() => {
    if (isResetPasswordPath || isResetMode) setView("reset-password");
  }, [isResetPasswordPath, isResetMode]);

  // Each view starts without the last one's error.
  useEffect(() => { setProblem(null); }, [view, activeTab, awaiting]);

  const viewName = awaiting ?? view;
  const shownView = useRef(viewName);
  useEffect(() => {
    if (shownView.current === viewName) return;
    shownView.current = viewName;
    document.getElementById(TITLE.id)?.focus();
  }, [viewName]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [displayName, setDisplayName] = useState("");

  const leaveRecoveryMode = async (nextPath: string = "/auth") => {
    if (isRecoveryMode) {
      await exitRecoveryMode({ signOut: true });
    }
    navigate(nextPath, { replace: true, state: { bypassRecoveryRedirect: true } });
  };
  const backToSignIn = () => { setAwaiting(null); setActiveTab("login"); setView("auth"); };

  // Supabase sends one email a minute: the wait starts with each one, so
  // "send it again" doesn't fail the moment it appears.
  const waitForEmail = (kind: Awaiting) => {
    setAwaiting(kind);
    startResendWait(kind === "unconfirmed-login" ? 0 : 60);
  };

  /** Runs one form: one thing at a time, and its error said in the form. */
  const run = async (action: () => Promise<void>, explain: (error: unknown) => string | null) => {
    if (isLoading) return;
    setIsLoading(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(isRateLimitError(error) ? t("auth.rateLimited") : explain(error));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const result = await signIn(email.trim(), password);
      if (result?.error) throw result.error;
      toast.success(t("auth.welcomeBack"));
      // The sign-in sets the user; <ReturnAfterSignIn /> then takes them back.
    }, (error) => {
      // Supabase refuses an account whose address was never confirmed: offer
      // the way out rather than a dead end.
      if (messageOf(error).includes("not confirmed")) { waitForEmail("unconfirmed-login"); return null; }
      // Our own words, never the raw ones, which can tell more than they should.
      return messageOf(error).includes("invalid login credentials") ? t("auth.invalidCredentials") : t("auth.loginFailed");
    });
  };

  const handleSignUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setProblem(t("auth.passwordTooShort")); return; }
    if (isTooLong(password)) { setProblem(t("auth.passwordTooLong")); return; }
    void run(async () => {
      const result = await signUp({ email: email.trim(), password, displayName: displayName.trim() });
      // An address that already has an account gets the same answer as a new
      // one, word for word: anything else would let a stranger find out who
      // has an account here. The email (or its absence) does the rest.
      if (result?.error && !/registered|exists|already/.test(messageOf(result.error))) throw result.error;
      if (result?.data?.session) toast.success(t("auth.accountCreatedWelcome"));
      else waitForEmail("signup");
    }, (error) => (isWeakPasswordError(error) ? t("auth.passwordWeak") : t("auth.signupFailed")));
  };

  const handleGoogleSignIn = () => run(async () => {
    const result = await signInWithGoogle();
    if (result?.error) throw result.error;
    // On success the browser leaves for Google.
  }, () => t("auth.googleFailed"));

  const handleForgotPassword = (e: React.FormEvent) => {
    e.preventDefault();
    // Supabase answers the same for an address it doesn't know, so this can't
    // be used to find out who has an account; neither can what we say.
    void run(async () => {
      const result = await sendPasswordReset(email.trim());
      if (result?.error) throw result.error;
      waitForEmail("reset");
    }, () => t("auth.resetLinkFailed"));
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) { setProblem(t("auth.passwordTooShort")); return; }
    if (isTooLong(newPassword)) { setProblem(t("auth.passwordTooLong")); return; }
    void run(async () => {
      // From the callback the reader already has the session the emailed link
      // gave them, so the password can be changed directly.
      const result = await confirmPasswordReset(newPassword);
      if (result?.error) throw result.error;
      await exitRecoveryMode({ signOut: true });
      toast.success(t("auth.passwordUpdated"));
      backToSignIn();
      navigate("/auth", { replace: true, state: { bypassRecoveryRedirect: true } });
    }, (error) => {
      if (/different from the old password|should be different/.test(messageOf(error))) return t("auth.passwordSameAsOld");
      return isWeakPasswordError(error) ? t("auth.passwordWeak") : t("auth.passwordResetFailed");
    });
  };

  const handleResend = () => run(async () => {
    const target = email.trim();
    if (!target) return;
    const result = awaiting === "reset" ? await sendPasswordReset(target) : await sendVerification(target);
    if (result && "error" in result && result.error) throw result.error;
    startResendWait(60);
    toast.success(t("auth.resent"));
  }, () => t("auth.resendFailed"));

  // Rendered in every branch below — without it these routes have no
  // <title> at all (the static index.html fallback is stripped at boot).
  // noindex: robots.txt already disallows /auth, this is belt-and-suspenders.
  const pageHead = (
    <PageHead
      title={awaiting ? t("auth.checkEmail") : view !== "auth" ? t("auth.resetPassword") : activeTab === "signup" ? t("auth.createAccount") : t("auth.signIn")}
      description={t("auth.continueJourney")}
      language={language}
    >
      <meta name="robots" content="noindex, nofollow" />
    </PageHead>
  );

  // Already signed in and not in a recovery flow — the forms are meaningless,
  // so send the reader on. That includes one waiting here for an email they
  // have just confirmed in another tab. (Recovery sessions render the
  // reset-password view, which must stay reachable.)
  if (user && view === "auth" && !isRecoveryMode) {
    return <ReturnAfterSignIn />;
  }

  if (awaiting) {
    const unconfirmed = awaiting === "unconfirmed-login";
    return (
      <AuthFrame language={language}>
        {pageHead}
        <div className="grid grid-cols-1 gap-3 justify-items-center text-center">
          <span className="grid place-items-center h-16 w-16 mb-1 rounded-full" style={{ border: "1px solid var(--line)", color: "var(--gold)" }}>
            <Mail className="h-8 w-8" aria-hidden="true" />
          </span>
          <h1 {...TITLE} aria-describedby="auth-awaiting" className="rs-display" style={{ fontSize: "clamp(34px, 4vw, 44px)", lineHeight: 1.05, outline: "none" }}>
            {unconfirmed ? t("auth.emailNotConfirmedTitle") : t("auth.checkEmail")}
          </h1>
          <p id="auth-awaiting" className={LEDE}>
            {unconfirmed ? t("auth.emailNotConfirmedDesc")
              : awaiting === "reset"
                ? (en ? `If ${email.trim()} has an account here, a link to choose a new password is on its way.` : `Dacă ${email.trim()} are un cont aici, linkul pentru o parolă nouă este pe drum.`)
                : `${t("auth.verificationSentTo")} ${email.trim()}.`}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 text-center">
          <p className={HINT}>
            {t("auth.didntGetEmail")}
            {awaiting === "signup" && <> {en ? "If you already have an account with this address, sign in instead." : "Dacă ai deja un cont cu această adresă, intră în el."}</>}
          </p>
          <Problem>{problem}</Problem>
          <Button className={PRIMARY} {...resting(isLoading || resendIn > 0 || !email.trim(), handleResend)}>
            {isLoading && <Loader2 className="animate-spin" aria-hidden="true" />}
            {t("auth.resend")}{resendIn > 0 && <span className="tabular-nums">({resendIn} s)</span>}
          </Button>
          <Button variant="outline" className={GHOST} onClick={backToSignIn}>{t("auth.backToSignIn")}</Button>
        </div>
      </AuthFrame>
    );
  }

  if (view === "forgot-password") {
    return (
      <AuthFrame language={language}>
        {pageHead}
        <Head eyebrow={en ? "Forgotten password" : "Parolă uitată"} title={t("auth.resetPassword")}>{t("auth.resetPasswordDesc")}</Head>
        <form onSubmit={handleForgotPassword} className="space-y-4">
          <EmailField id="reset-email" value={email} onChange={setEmail} />
          <Problem>{problem}</Problem>
          <Submit busy={isLoading}>{t("auth.sendLink")}</Submit>
          <Button variant="ghost" className={QUIET} onClick={() => setView("auth")}>{t("auth.backToSignIn")}</Button>
        </form>
      </AuthFrame>
    );
  }

  if (view === "reset-password") {
    // No session and nothing on its way: the link was used, or is too old.
    if (!user && (!isResetMode || !authLoading)) {
      return (
        <AuthFrame language={language}>
          {pageHead}
          <Head eyebrow={en ? "The link has expired" : "Linkul a expirat"} title={t("auth.invalidResetLink")}>{t("auth.invalidResetLinkDesc")}</Head>
          <div className="space-y-4">
            <p className={HINT}>{t("auth.invalidResetLinkHelp")}</p>
            <Button className={PRIMARY} onClick={() => { setView("forgot-password"); void leaveRecoveryMode("/auth"); }}>{t("auth.requestNewLink")}</Button>
            <Button variant="ghost" className={QUIET} onClick={() => { setView("auth"); void leaveRecoveryMode("/auth"); }}>{t("auth.backToSignIn")}</Button>
          </div>
        </AuthFrame>
      );
    }

    return (
      <AuthFrame language={language}>
        {pageHead}
        <Head eyebrow={en ? "Almost there" : "Aproape gata"} title={t("auth.newPassword")}>{t("auth.newPasswordDesc")}</Head>
        <form onSubmit={handleResetPassword} className="space-y-4">
          <PasswordField id="new-password" label={t("auth.newPassword")} isNew value={newPassword} onChange={setNewPassword} />
          <Problem>{problem}</Problem>
          <Submit busy={isLoading}>{t("auth.savePassword")}</Submit>
          <Button variant="ghost" className={QUIET} onClick={() => { setView("auth"); void leaveRecoveryMode("/auth"); }}>{t("auth.cancel")}</Button>
        </form>
      </AuthFrame>
    );
  }

  const google = (
    <>
      <div className="flex items-center gap-3 my-4">
        <Thread className="flex-1" />
        <span className="sb-meta">{t("auth.orContinueWith")}</span>
        <Thread className="flex-1" />
      </div>
      <Button variant="outline" className={GHOST} {...resting(isLoading, handleGoogleSignIn)}>
        <GoogleIcon />
        {en ? "Continue with Google" : "Continuă cu Google"}
      </Button>
    </>
  );

  return (
    <AuthFrame language={language}>
      {pageHead}
      <Head
        eyebrow={activeTab === "login" ? (en ? "Welcome back" : "Bine ai revenit") : (en ? "A reader's account" : "Un cont de cititor")}
        title={activeTab === "login" ? t("auth.continueJourney") : t("auth.startStory")}
      />
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList aria-label={en ? "Sign in or sign up" : "Autentificare sau înregistrare"} className="grid w-full grid-cols-2 rounded-full p-1 h-12 bg-transparent border border-[color:var(--line)]">
          <TabsTrigger value="login" className="h-full rounded-full font-ui font-semibold text-[14px] data-[state=active]:bg-[color:var(--gold)] data-[state=active]:text-[color:var(--on-gold)]">{t("auth.signIn")}</TabsTrigger>
          <TabsTrigger value="signup" className="h-full rounded-full font-ui font-semibold text-[14px] data-[state=active]:bg-[color:var(--gold)] data-[state=active]:text-[color:var(--on-gold)]">{t("auth.signUp")}</TabsTrigger>
        </TabsList>

        <TabsContent value="login">
          <form onSubmit={handleSignIn} className="space-y-4">
            <EmailField id="email" value={email} onChange={setEmail} />
            <PasswordField id="password" label={t("auth.password")} value={password} onChange={setPassword} />
            <div className="flex justify-end">
              <Button variant="link" className="px-0 h-8 font-display italic text-[17px] text-[color:var(--gold)] underline underline-offset-4" onClick={() => setView("forgot-password")}>
                {t("auth.forgotPassword")}
              </Button>
            </div>
            <Problem>{problem}</Problem>
            <Submit busy={isLoading}>{t("auth.signIn")}</Submit>
            {google}
          </form>
        </TabsContent>

        <TabsContent value="signup">
          <form onSubmit={handleSignUp} className="space-y-4">
            <Field id="name" label={t("auth.displayName")} icon={User} autoComplete="nickname" placeholder="Ion Popescu" maxLength={60} hint={t("auth.displayNameHint")} value={displayName} onChange={setDisplayName} />
            <EmailField id="signup-email" value={email} onChange={setEmail} />
            <PasswordField id="signup-password" label={t("auth.password")} isNew value={password} onChange={setPassword} />
            <Problem>{problem}</Problem>
            <Submit busy={isLoading}>{t("auth.createAccount")}</Submit>
            {google}
          </form>
        </TabsContent>
      </Tabs>

      {/* What signing up agrees to, beside the buttons that do it (both the
          form and Google, which also creates an account). */}
      <footer className="grid grid-cols-1 gap-5">
        <Thread style={{ opacity: 0.3 }} />
        <p className="sb-meta text-center m-0">
          {en ? (
            <>By creating an account or continuing with Google, you confirm you're at least 16 and agree to our <Link to="/terms" className="sb-link">Terms of Service</Link>. Our <Link to="/privacy" className="sb-link">Privacy Policy</Link> explains how we handle your data.</>
          ) : (
            <>Creând un cont sau continuând cu Google, confirmi că ai cel puțin 16 ani și ești de acord cu <Link to="/terms" className="sb-link">Termenii și Condițiile</Link>. <Link to="/privacy" className="sb-link">Politica de Confidențialitate</Link> explică cum îți gestionăm datele.</>
          )}
        </p>
      </footer>
    </AuthFrame>
  );
};

export default Auth;
