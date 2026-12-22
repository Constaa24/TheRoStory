import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { takeReturnPath } from "@/lib/return-path";
import { takeGoogleAnswer } from "@/lib/google-sign-in";
import type { EmailOtpType } from "@supabase/supabase-js";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/hooks/use-language";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/layout/PageHead";
import { motion } from "framer-motion";
import { ReducedMotionConfig } from "@/components/ui/reduced-motion-config";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

/**
 * Maps Supabase's `error_code` to our own copy.
 *
 * The provider also sends a human-readable `error_description`, but that
 * value is just a URL query parameter — anyone can link to
 * /auth/callback?error_description=<anything> and have arbitrary text
 * rendered on our domain inside an official-looking error card. React
 * escapes it so there is no XSS, but it is a ready-made phishing surface
 * ("Your account was suspended, call this number"). So we never display
 * the supplied string: we recognize the code and write the message
 * ourselves, falling back to a generic line for anything unknown.
 */
const authErrorMessage = (code: string | null, language: "en" | "ro"): string => {
  const en = language === "en";
  switch (code) {
    case "otp_expired":
      return en
        ? "This link has expired. Please request a new one."
        : "Acest link a expirat. Te rugăm să soliciți unul nou.";
    case "access_denied":
      return en
        ? "Access was denied. Please try signing in again."
        : "Accesul a fost refuzat. Te rugăm să încerci din nou.";
    case "google_failed":
      return en
        ? "Google sign-in didn't complete. Please try again."
        : "Autentificarea cu Google nu s-a încheiat. Te rugăm să încerci din nou.";
    case "invalid_request":
    case "validation_failed":
      return en
        ? "This verification link is not valid."
        : "Acest link de verificare nu este valid.";
    case "user_already_exists":
      return en
        ? "An account with this email already exists. Try signing in instead."
        : "Există deja un cont cu acest email. Încearcă să te autentifici.";
    case "over_email_send_rate_limit":
      return en
        ? "Too many attempts. Please wait a few minutes and try again."
        : "Prea multe încercări. Te rugăm să aștepți câteva minute.";
    default:
      return en
        ? "The verification link is invalid or has expired."
        : "Link-ul de verificare este invalid sau a expirat.";
  }
};

const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const { enterRecoveryMode, exitRecoveryMode } = useAuth();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [isEmailVerificationFlow, setIsEmailVerificationFlow] = useState(false);
  const hasHandledRef = useRef(false);
  const mountedRef = useRef(true);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Read language via a ref so the callback effect doesn't re-run on
  // language switch — the PKCE exchange must only happen once.
  const languageRef = useRef(language);
  useEffect(() => { languageRef.current = language; }, [language]);

  useEffect(() => {
    mountedRef.current = true;
    const pendingTimeouts = new Set<ReturnType<typeof setTimeout>>();

    // Safety net: if every code path inside handleCallback silently early-
    // returns (e.g. an AbortError swallowed in the catch), the spinner can
    // sit forever. Force an error state after the worst-case legitimate
    // path duration plus a buffer.
    //
    // handleCallback's slowest legitimate path is exchangeCodeForSession
    // (10s timeout) potentially followed by getSession (10s timeout) =
    // 20s. We give it 25s before declaring it stuck.
    const stuckLoaderTimer = setTimeout(() => {
      if (!mountedRef.current) return;
      setStatus(prev => {
        // Only flip to error if we're still loading. If success/error
        // already landed, leave them alone — and crucially don't set
        // errorMessage in that case, since it would persist as stale
        // text the next time error is rendered.
        if (prev !== "loading") return prev;
        setErrorMessage(
          languageRef.current === "en"
            ? "This is taking longer than expected. Please try again."
            : "Durează mai mult decât de obicei. Te rugăm să încerci din nou."
        );
        return "error";
      });
    }, 25000);
    pendingTimeouts.add(stuckLoaderTimer);

    const scheduleRedirect = (path: string, delayMs: number) => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          navigate(path);
        }
      }, delayMs);
    };

    const withTimeout = async <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        return await Promise.race([
          promise,
          new Promise<T>((_, reject) => {
            const id = setTimeout(() => reject(new Error(`${label} timed out. Please try again.`)), ms);
            timeoutId = id;
            pendingTimeouts.add(id);
          })
        ]);
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          pendingTimeouts.delete(timeoutId);
        }
      }
    };

    if (hasHandledRef.current) {
      return () => {
        mountedRef.current = false;
        if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      };
    }
    hasHandledRef.current = true;

    const handleCallback = async () => {
      try {
        // Back from Google (lib/google-sign-in took the answer out of the address).
        const google = takeGoogleAnswer();
        if (google) {
          let failure: string | null = null;
          if (google.ok) {
            const { error } = await withTimeout(
              supabase.auth.signInWithIdToken({ provider: "google", token: google.token, nonce: google.nonce }),
              10000,
              "Google sign-in"
            ).catch((error: unknown) => ({ error }));
            if (error) failure = "google_failed";
          } else {
            failure = google.reason === "denied" ? "access_denied" : "google_failed";
          }
          if (!mountedRef.current) return;
          if (failure) {
            setStatus("error");
            setErrorMessage(authErrorMessage(failure, languageRef.current));
            return;
          }
          void exitRecoveryMode();
          setStatus("success");
          scheduleRedirect(takeReturnPath() ?? "/", 2000);
          return;
        }

        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));

        const code = searchParams.get("code");
        const tokenHash = searchParams.get("token_hash");
        const flow = searchParams.get("flow");
        const type = searchParams.get("type") || hashParams.get("type");
        const isRecoveryFlow = flow === "recovery" || type === "recovery";
        const isVerificationFlow =
          flow === "verification" ||
          type === "signup" ||
          type === "email_change" ||
          type === "invite";
        const errorCode = searchParams.get("error_code") || hashParams.get("error_code");
        // Presence only — the value is never rendered (see authErrorMessage).
        const hasErrorDescription = Boolean(
          searchParams.get("error_description") || hashParams.get("error_description")
        );

        if (isRecoveryFlow && mountedRef.current) {
          setIsPasswordRecovery(true);
          setIsEmailVerificationFlow(false);
        } else if (isVerificationFlow && mountedRef.current) {
          setIsEmailVerificationFlow(true);
        }

        if (errorCode || hasErrorDescription) {
          if (!mountedRef.current) return;
          setStatus("error");
          setErrorMessage(authErrorMessage(errorCode, languageRef.current));
          return;
        }

        if (code) {
          const { error } = await withTimeout(
            supabase.auth.exchangeCodeForSession(code),
            10000,
            "Session exchange"
          );
          if (!mountedRef.current) return;

          if (error) {
            // The PKCE code may have been consumed by the SDK already in
            // another context (e.g. a background tab). If a session exists,
            // the login succeeded — treat it as success.
            const { data: { session: existingSession } } = await supabase.auth.getSession();
            if (existingSession) {
              void exitRecoveryMode();
              setStatus("success");
              scheduleRedirect(takeReturnPath() ?? "/", 2000);
              return;
            }
            // Opened in another browser than the one that asked (a link sent
            // from the laptop, tapped on the phone): there is no PKCE
            // verifier here. For a sign-up the address IS verified by now, so
            // say so and send the reader to sign in; otherwise say what to do.
            if ((error as { name?: string }).name === "AuthPKCECodeVerifierMissingError") {
              if (isVerificationFlow) {
                setStatus("success");
                scheduleRedirect("/auth", 2500);
                return;
              }
              setStatus("error");
              setErrorMessage(
                languageRef.current === "en"
                  ? "Open this link in the same browser where you asked for it, or request a new one."
                  : "Deschide acest link în același browser în care l-ai cerut sau cere unul nou."
              );
              return;
            }
            setStatus("error");
            setErrorMessage(authErrorMessage((error as { code?: string }).code ?? null, languageRef.current));
            return;
          }

          if (isRecoveryFlow) {
            enterRecoveryMode();
            setIsPasswordRecovery(true);
            setStatus("success");
            scheduleRedirect("/reset-password?mode=reset", 1500);
            return;
          }

          void exitRecoveryMode();
          setStatus("success");
          scheduleRedirect(takeReturnPath() ?? "/", 2000);
          return;
        }

        // Some Supabase recovery links use token_hash + type=recovery instead of code.
        if (tokenHash && type) {
          // Only honor known OTP types — never trust the URL value as an
          // arbitrary string. Garbage values fail fast with a clear error
          // instead of being forwarded to the SDK.
          if (!ALLOWED_OTP_TYPES.has(type as EmailOtpType)) {
            if (!mountedRef.current) return;
            setStatus("error");
            setErrorMessage(
              languageRef.current === "en"
                ? "Unsupported verification link."
                : "Link de verificare neacceptat."
            );
            return;
          }

          const { error } = await withTimeout(
            supabase.auth.verifyOtp({
              token_hash: tokenHash,
              type: type as EmailOtpType,
            }),
            10000,
            "OTP verification"
          );
          if (!mountedRef.current) return;

          if (error) {
            setStatus("error");
            setErrorMessage(authErrorMessage((error as { code?: string }).code ?? null, languageRef.current));
            return;
          }

          setStatus("success");
          if (isRecoveryFlow) {
            enterRecoveryMode();
            setIsPasswordRecovery(true);
            scheduleRedirect("/reset-password?mode=reset", 1500);
          } else {
            void exitRecoveryMode();
            scheduleRedirect(takeReturnPath() ?? "/", 2000);
          }
          return;
        }

        // No code, no token_hash. Decide based on flow type:
        //   - Recovery: look for a session that was already exchanged in
        //     another tab.
        //   - Verification: Supabase already verified the email server-side
        //     before redirecting here. The presence of `type=signup` (or
        //     `email_change`/`invite`) without an `error_code` param IS the
        //     success signal — an expired link would have come back with
        //     `error_code=otp_expired` which we caught above.
        //   - Otherwise: someone navigated to /auth/callback manually;
        //     don't silently celebrate "Signed In".
        if (isRecoveryFlow) {
          const { data: { session } } = await withTimeout(
            supabase.auth.getSession(),
            10000,
            "Session lookup"
          );
          if (!mountedRef.current) return;

          if (session) {
            enterRecoveryMode();
            setIsPasswordRecovery(true);
            setStatus("success");
            scheduleRedirect("/reset-password?mode=reset", 1500);
            return;
          }
        } else if (isVerificationFlow) {
          // If supabase-js managed to extract a session from the URL hash
          // (implicit flow), we can land the user signed-in. If not (server-
          // side verify with no token handoff), they'll just need to log in
          // — we still show success because the email IS verified.
          const { data: { session } } = await supabase.auth.getSession();
          if (!mountedRef.current) return;

          void exitRecoveryMode();
          setStatus("success");
          scheduleRedirect(session ? (takeReturnPath() ?? "/") : "/auth", 2000);
          return;
        }

        if (!mountedRef.current) return;

        // Last resort: if a session already exists the user is authenticated
        // (SDK or another tab handled the handshake). Redirect as success.
        const { data: { session: fallbackSession } } = await supabase.auth.getSession();
        if (fallbackSession) {
          void exitRecoveryMode();
          setStatus("success");
          scheduleRedirect(takeReturnPath() ?? "/", 2000);
          return;
        }

        setStatus("error");
        setErrorMessage(authErrorMessage(null, languageRef.current));
      } catch (err) {
        if (!mountedRef.current) return;

        if (err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted'))) {
          return;
        }

        setStatus("error");
        setErrorMessage(authErrorMessage(null, languageRef.current));
      }
    };

    void handleCallback();

    return () => {
      mountedRef.current = false;
      pendingTimeouts.forEach(clearTimeout);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
    // language intentionally omitted — read via languageRef so the PKCE
    // exchange isn't re-triggered when the user toggles language mid-callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  return (
    <div className="ed-container rs-in flex justify-center items-center" style={{ minHeight: '70vh', paddingTop: 'clamp(56px, 8vw, 120px)', paddingBottom: 48 }}>
      <PageHead
        title={language === "en" ? "Signing in" : "Autentificare"}
        description={language === "en"
          ? "Completing your RoStory sign-in."
          : "Se finalizează autentificarea RoStory."}
        language={language}
      >
        <meta name="robots" content="noindex, nofollow" />
      </PageHead>
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full"
        style={{ maxWidth: 560 }}
      >
        {/* The same dashed-edged letter as the newsletter confirmation. */}
        <Card className="text-center shadow-none" style={{ padding: 'clamp(28px, 5vw, 56px)', borderRadius: 28, border: '1.5px dashed var(--gold-deep)', background: 'var(--paper)' }}>
          <CardHeader className="p-0 gap-3">
            <div className="flex justify-center mb-2">
              {status === "loading" && <Loader2 className="h-9 w-9 animate-spin" style={{ color: 'var(--gold)' }} aria-hidden="true" />}
              {status === "success" && <CheckCircle2 className="h-10 w-10" style={{ color: 'var(--gold)' }} aria-hidden="true" />}
              {status === "error" && <AlertCircle className="h-10 w-10" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
            </div>
            <CardTitle className="rs-display" style={{ fontSize: 'clamp(34px, 4.6vw, 52px)', lineHeight: 1.02 }}>
              {status === "loading" && (isPasswordRecovery
                ? (language === "en" ? "Authenticating..." : "Se autentifică...")
                : (isEmailVerificationFlow
                  ? (language === "en" ? "Verifying..." : "Se verifică...")
                  : (language === "en" ? "Signing In..." : "Se autentifică...")))}
              {status === "success" && !isPasswordRecovery && isEmailVerificationFlow && (language === "en" ? "Email Verified!" : "Email Verificat!")}
              {status === "success" && !isPasswordRecovery && !isEmailVerificationFlow && (language === "en" ? "Signed In" : "Autentificat")}
              {status === "success" && isPasswordRecovery && (language === "en" ? "Authenticated" : "Autentificat")}
              {status === "error" && (isPasswordRecovery || isEmailVerificationFlow
                ? (language === "en" ? "Verification Failed" : "Verificare Eșuată")
                : (language === "en" ? "Authentication Failed" : "Autentificare Eșuată"))}
            </CardTitle>
            <CardDescription className="m-0" style={{ fontSize: 18, lineHeight: 1.6, color: 'var(--text-dim)' }}>
              {status === "loading" && (isPasswordRecovery
                ? (language === "en"
                  ? "Please wait while we prepare password reset..."
                  : "Te rugăm să aștepți pregătirea resetării parolei...")
                : (isEmailVerificationFlow
                  ? (language === "en"
                    ? "Please wait while we verify your email..."
                    : "Te rugăm să aștepți verificarea email-ului...")
                  : (language === "en"
                    ? "Please wait while we complete sign-in..."
                    : "Te rugăm să aștepți finalizarea autentificării...")))}
              {status === "success" && !isPasswordRecovery && isEmailVerificationFlow && (language === "en" ? "Your email has been confirmed. Redirecting..." : "Email-ul tău a fost confirmat. Redirecționare...")}
              {status === "success" && !isPasswordRecovery && !isEmailVerificationFlow && (language === "en" ? "Authentication successful. Redirecting..." : "Autentificare reușită. Redirecționare...")}
              {status === "success" && isPasswordRecovery && (language === "en" ? "Redirecting to set new password..." : "Redirecționare pentru parola nouă...")}
              {status === "error" && errorMessage}
            </CardDescription>
          </CardHeader>
          {status === "error" && (
            <CardContent className="p-0 mt-7 flex flex-wrap justify-center gap-3">
              <Button
                size="lg"
                onClick={() => navigate(isEmailVerificationFlow ? "/auth?mode=signup" : "/auth")}
              >
                {isEmailVerificationFlow
                  ? (language === "en" ? "Back to Sign Up" : "Înapoi la Înregistrare")
                  : (language === "en" ? "Back to Login" : "Înapoi la Autentificare")}
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={() => navigate("/")}
              >
                {language === "en" ? "Go to homepage" : "Mergi la Acasă"}
              </Button>
            </CardContent>
          )}
        </Card>
      </motion.div>
    </div>
  );
};

// See components/ui/reduced-motion-config.tsx — keeps framer-motion in this
// lazy chunk rather than the app entry point.
const AuthCallbackPage: React.FC = () => (
  <ReducedMotionConfig>
    <AuthCallback />
  </ReducedMotionConfig>
);

export default AuthCallbackPage;
