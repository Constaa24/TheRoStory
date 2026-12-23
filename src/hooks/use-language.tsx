import React, { createContext, useContext, useEffect, useCallback, useMemo } from "react";
import { localizedPath, stripLanguage, type Language } from "@/lib/locale";

/**
 * Union of every key in the EN dictionary. Typing t() against this catches
 * typo'd keys at compile time instead of silently rendering '' at runtime.
 */
type TranslationKey = keyof typeof translations["en"];

/**
 * Romanian writes "Continuă-ți", "s-a", "și-a" with a hyphen, and a browser
 * may break the line right after it, leaving "Continuă-" at the end of one
 * line and "ți" alone on the next. A word joiner (U+2060, invisible, zero
 * width) after the hyphen forbids that break. It draws no glyph, so no
 * font can show a missing-character box for it.
 */
export const glueHyphens = (text: string): string => text.replace(/(\p{L})-(?=\p{L})/gu, "$1-\u2060");

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: TranslationKey) => string;
}

const translations = {
  en: {
    "role.guest": "Guest",
    "role.reader": "Reader",
    "role.writer": "Writer",
    "role.admin": "Admin",
    "nav.home": "Stories",
    "nav.categories": "Shelves",
    "nav.support": "Support",
    "nav.myStory": "My Story",
    "nav.contactUs": "Contact",
    "nav.admin": "Admin",
    "nav.logout": "Sign out",
    "nav.openMenu": "Open menu",
    "nav.closeMenu": "Close menu",
    "articles.noArticles": "No stories on this shelf yet.",
    "contact.title": "Contact Us",
    "contact.subtitle": "Have a question or a story to share? We'd love to hear from you!",
    "contact.namePlaceholder": "Your full name",
    "contact.emailPlaceholder": "you@example.com",
    "contact.messagePlaceholder": "Tell us what’s on your mind…",
    "contact.error": "The letter could not be sent. It is still here: please try again.",
    "contact.validation.name": "Name must be at least 2 characters.",
    "contact.validation.email": "Please enter a valid email address.",
    "contact.validation.message": "Message must be at least 10 characters.",
    "profile.subtitle": "Your saved stories, your notes and your account.",
    "profile.displayName": "Display name",
    "profile.email": "Email address",
    "profile.avatar": "Profile picture",
    "profile.update": "Save changes",
    "profile.updating": "Saving…",
    "profile.success": "Saved.",
    "profile.error": "It could not be saved. Please try again.",
    "nav.profile": "Profile",
    "nav.map": "Atlas",

    "nav.favorites": "Saved stories",
    "nav.dashboard": "Dashboard",
    "auth.welcomeBack": "Welcome back!",
    "auth.loginFailed": "You could not be signed in. Please try again.",
    "auth.invalidCredentials": "That email and password don’t match an account.",
    "auth.accountCreatedWelcome": "Account created. Welcome!",
    "auth.signupFailed": "The account could not be created. Please try again.",
    "auth.passwordTooShort": "Password must be at least 8 characters.",
    "auth.passwordTooLong": "That password is too long. Use at most 72 characters; a letter with an accent counts as two.",
    "auth.passwordHint": "At least 8 characters.",
    "auth.passwordWeak": "That password is too easy to guess, or is known from a leak elsewhere. Please choose another one.",
    "auth.googleFailed": "Google sign-in failed. Please try again.",
    "auth.resetLinkFailed": "The link could not be sent. Please try again.",
    "auth.passwordUpdated": "Password changed. You can sign in with it now.",
    "auth.passwordResetFailed": "The password could not be changed. Please try again.",
    "auth.rateLimited": "Too many attempts. Please wait a few minutes and try again.",
    "auth.passwordSameAsOld": "Your new password must be different from the current one.",
    "auth.checkEmail": "Check your email",
    "auth.verificationSentTo": "We sent a verification link to",
    "auth.didntGetEmail": "Didn’t get it? Check your spam folder first.",
    "auth.resend": "Send it again",
    "auth.resent": "Sent again. Check your inbox.",
    "auth.resendFailed": "It could not be sent again. Please try again.",
    "auth.emailNotConfirmedTitle": "Please verify your email",
    "auth.emailNotConfirmedDesc": "We need to confirm this email address before you can sign in.",
    "auth.resetPassword": "Reset your password",
    "auth.resetPasswordDesc": "Write your email and we’ll send you a link to choose a new one.",
    "auth.sendLink": "Send the link",
    "auth.backToSignIn": "Back to sign in",
    "auth.invalidResetLink": "This link no longer works",
    "auth.invalidResetLinkDesc": "It was already used, or it is too old.",
    "auth.invalidResetLinkHelp": "Ask for a new one and we’ll send it to your email.",
    "auth.requestNewLink": "Ask for a new link",
    "auth.newPassword": "New password",
    "auth.newPasswordDesc": "Choose a new password for your account.",
    "auth.savePassword": "Save the password",
    "auth.cancel": "Cancel",
    "auth.continueJourney": "Continue your journey",
    "auth.startStory": "Start your story",
    "auth.signIn": "Sign in",
    "auth.signUp": "Sign up",
    "auth.displayName": "Display name",
    "auth.displayNameHint": "Shown beside the notes you leave.",
    "auth.password": "Password",
    "auth.showPassword": "Show password",
    "auth.hidePassword": "Hide password",
    "auth.forgotPassword": "Forgot password?",
    "auth.orContinueWith": "Or continue with",
    "auth.createAccount": "Create account",
  },
  ro: {
    "role.guest": "Vizitator",
    "role.reader": "Cititor",
    "role.writer": "Scriitor",
    "role.admin": "Administrator",
    "nav.home": "Povești",
    "nav.categories": "Rafturi",
    "nav.support": "Susține",
    "nav.myStory": "Povestea mea",
    "nav.contactUs": "Contact",
    "nav.admin": "Admin",
    "nav.logout": "Deconectare",
    "nav.openMenu": "Deschide meniul",
    "nav.closeMenu": "Închide meniul",
    "articles.noArticles": "Încă nu există povești pe acest raft.",
    "contact.title": "Contactează-ne",
    "contact.subtitle": "Ai o întrebare sau o poveste de împărtășit? Ne-ar plăcea să te ascultăm!",
    "contact.namePlaceholder": "Numele tău complet",
    "contact.emailPlaceholder": "tu@exemplu.ro",
    "contact.messagePlaceholder": "Spune-ne ce ai pe suflet…",
    "contact.error": "Scrisoarea nu a putut fi trimisă. E încă aici: încearcă din nou.",
    "contact.validation.name": "Numele trebuie să aibă cel puțin 2 caractere.",
    "contact.validation.email": "Te rugăm să introduci o adresă de email validă.",
    "contact.validation.message": "Mesajul trebuie să aibă cel puțin 10 caractere.",
    "profile.subtitle": "Poveștile păstrate, notele și contul tău.",
    "profile.displayName": "Nume afișat",
    "profile.email": "Adresă de email",
    "profile.avatar": "Poză de profil",
    "profile.update": "Salvează modificările",
    "profile.updating": "Se salvează…",
    "profile.success": "Salvat.",
    "profile.error": "Nu a putut fi salvat. Te rugăm să încerci din nou.",
    "nav.profile": "Profil",
    "nav.map": "Atlas",

    "nav.favorites": "Povești păstrate",
    "nav.dashboard": "Panou control",
    "auth.welcomeBack": "Bine ai revenit!",
    "auth.loginFailed": "Autentificarea nu a reușit. Te rugăm să încerci din nou.",
    "auth.invalidCredentials": "Emailul și parola nu se potrivesc cu niciun cont.",
    "auth.accountCreatedWelcome": "Cont creat. Bine ai venit!",
    "auth.signupFailed": "Contul nu a putut fi creat. Te rugăm să încerci din nou.",
    "auth.passwordTooShort": "Parola trebuie să aibă cel puțin 8 caractere.",
    "auth.passwordTooLong": "Parola este prea lungă. Folosește cel mult 72 de caractere; o literă cu diacritice se numără de două ori.",
    "auth.passwordHint": "Cel puțin 8 caractere.",
    "auth.passwordWeak": "Parola este prea ușor de ghicit sau a apărut într-o scurgere de date din altă parte. Te rugăm să alegi alta.",
    "auth.googleFailed": "Autentificarea cu Google a eșuat. Te rugăm să încerci din nou.",
    "auth.resetLinkFailed": "Linkul nu a putut fi trimis. Te rugăm să încerci din nou.",
    "auth.passwordUpdated": "Parola a fost schimbată. Te poți autentifica acum cu ea.",
    "auth.passwordResetFailed": "Parola nu a putut fi schimbată. Te rugăm să încerci din nou.",
    "auth.rateLimited": "Prea multe încercări. Te rugăm să aștepți câteva minute și să încerci din nou.",
    "auth.passwordSameAsOld": "Noua parolă trebuie să fie diferită de cea curentă.",
    "auth.checkEmail": "Verifică-ți emailul",
    "auth.verificationSentTo": "Am trimis un link de verificare la",
    "auth.didntGetEmail": "Nu l-ai primit? Verifică mai întâi folderul spam.",
    "auth.resend": "Trimite din nou",
    "auth.resent": "Trimis din nou. Verifică-ți inboxul.",
    "auth.resendFailed": "Nu a putut fi trimis din nou. Te rugăm să încerci din nou.",
    "auth.emailNotConfirmedTitle": "Te rugăm să-ți verifici emailul",
    "auth.emailNotConfirmedDesc": "Trebuie să confirmăm această adresă de email înainte să te poți autentifica.",
    "auth.resetPassword": "Resetează-ți parola",
    "auth.resetPasswordDesc": "Scrie-ți emailul și îți trimitem un link ca să alegi alta.",
    "auth.sendLink": "Trimite linkul",
    "auth.backToSignIn": "Înapoi la autentificare",
    "auth.invalidResetLink": "Linkul nu mai funcționează",
    "auth.invalidResetLinkDesc": "A fost deja folosit sau este prea vechi.",
    "auth.invalidResetLinkHelp": "Cere unul nou și ți-l trimitem pe email.",
    "auth.requestNewLink": "Cere un link nou",
    "auth.newPassword": "Parolă nouă",
    "auth.newPasswordDesc": "Alege o parolă nouă pentru contul tău.",
    "auth.savePassword": "Salvează parola",
    "auth.cancel": "Anulează",
    "auth.continueJourney": "Continuă-ți călătoria",
    "auth.startStory": "Începe-ți povestea",
    "auth.signIn": "Autentificare",
    "auth.signUp": "Înregistrare",
    "auth.displayName": "Nume afișat",
    "auth.displayNameHint": "Apare lângă notele pe care le lași.",
    "auth.password": "Parolă",
    "auth.showPassword": "Afișează parola",
    "auth.hidePassword": "Ascunde parola",
    "auth.forgotPassword": "Ai uitat parola?",
    "auth.orContinueWith": "Sau continuă cu",
    "auth.createAccount": "Creează cont",
  }
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

/**
 * Language is derived from the URL (English bare, Romanian under /ro) and
 * resolved in main.tsx before the app mounts, so it arrives here as a prop
 * rather than being held as state. It used to live in localStorage alone,
 * which is exactly why both languages shared one address and only English
 * was ever indexed — see lib/locale.ts.
 *
 * localStorage still holds a *preference*, not the source of truth: it only
 * decides where a visitor landing on the bare root gets sent (see the
 * redirect in main.tsx), and the URL always wins over it. It is written only
 * when the reader switches language themselves (setLanguage below). It used
 * to be written on every page load, so a reader who opened one shared
 * Romanian link was sent to Romanian on every later visit to the home page.
 */
export const LanguageProvider: React.FC<{ children: React.ReactNode; language: Language }> = ({ children, language }) => {
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
    }
  }, [language]);

  /**
   * Switching language is a navigation, not a state update: the same page in
   * the other locale is a different URL. Done as a full document load rather
   * than a client-side transition because the Router's basename is fixed at
   * mount — changing the prefix means rebuilding the router, and a reload is
   * both simpler and guaranteed correct. Language switching is a rare,
   * deliberate action, so the cost is acceptable.
   */
  const setLanguage = useCallback((next: Language) => {
    if (next === language) return;
    // Kept BEFORE navigating: the redirect in main.tsx reads the preference as
    // the new page loads, and an old one would send the reader straight back.
    try {
      window.localStorage.setItem("rostory_lang", next);
    } catch {
      // Ignore browser storage restrictions
    }
    const { pathname, search, hash } = window.location;
    window.location.assign(localizedPath(next, stripLanguage(pathname)) + search + hash);
  }, [language]);

  const t = useCallback((key: TranslationKey) => {
    // Fall back to English when a key is missing in the active language so a
    // gap in one dictionary shows readable text instead of a blank. (Key
    // validity itself is enforced at compile time via TranslationKey.)
    const value = translations[language][key] ?? translations.en[key];
    if (value === undefined) {
      if (import.meta.env.DEV) {
        console.warn(`[i18n] Missing translation key: "${key}"`);
      }
      return '';
    }
    return language === "ro" ? glueHyphens(value) : value;
  }, [language]);

  // Stable identity so consumers don't re-render on unrelated provider
  // renders; `t` is memoized above for the same reason.
  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
};
