/**
 * Google sign-in through the site's own address.
 *
 * supabase.auth.signInWithOAuth sends Google's answer to the Supabase
 * project, so Google's screen named "<project-ref>.supabase.co" as the place
 * the reader was signing in to. Here Google answers on our own callback page
 * instead, with an ID token, and that page hands the token to Supabase
 * (signInWithIdToken). Same Google client, so it is the same account either way.
 *
 * What PKCE did for the old route (see lib/supabase.ts), two one-time values
 * do for this one, both made here and kept for this tab only:
 *   state  comes back in the address: an answer this tab didn't ask for (a
 *          link someone else made) is refused before it reaches Supabase;
 *   nonce  goes to Google hashed and comes back inside the signed token, and
 *          Supabase compares the two: a token issued for anything else fails.
 *
 * IMPORTANT: Google only answers on an address registered for the client
 * (Google Cloud -> Google Auth Platform -> Clients -> Authorized redirect
 * URIs). Both languages have to be there:
 *   https://therostory.com/auth/callback
 *   https://therostory.com/ro/auth/callback
 * The supabase.co one stays too: localhost and preview deployments aren't
 * registered, so they still sign in through Supabase.
 */

const KEY = "rostory_google_sign_in";
const OWN_ORIGIN = "https://therostory.com";

/** Public by design: it is in the address of every Google sign-in page. */
export const GOOGLE_CLIENT_ID = "147187915412-6icj6ibci3svj9ptcjfk61dvbtuligd9.apps.googleusercontent.com";

export type GoogleAnswer =
  | { ok: true; token: string; nonce: string }
  /** `denied`: the reader pressed Cancel. `unexpected`: not the answer to a question this tab asked. */
  | { ok: false; reason: "denied" | "unexpected" };

export const canUseOwnAddress = (origin = window.location.origin): boolean => origin === OWN_ORIGIN;

const randomValue = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");

const sha256 = async (value: string): Promise<string> =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

/** Remembers the one-time values and returns the Google address to go to. Throws if storage is blocked. */
export const prepareGoogleSignIn = async (redirectUri: string, language: "en" | "ro"): Promise<string> => {
  const state = randomValue();
  const nonce = randomValue();
  const hashed = await sha256(nonce);
  sessionStorage.setItem(KEY, JSON.stringify({ state, nonce }));
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "id_token",
    scope: "openid email profile",
    state,
    nonce: hashed,
    hl: language,
  })}`;
};

let pending: GoogleAnswer | null = null;

/**
 * Takes Google's answer out of the address bar, before anything else (the
 * audience measurement, the router, the browser's history) sees the token.
 * Called once, as the app starts. An address without an answer from Google is
 * left alone: Supabase's email links use the same page.
 */
export const captureGoogleAnswer = (): void => {
  const { pathname, search, hash } = window.location;
  if (!/^(?:\/ro)?\/auth\/callback\/?$/.test(pathname)) return;
  const answer = new URLSearchParams(hash.replace(/^#/, ""));
  const token = answer.get("id_token");
  // Supabase never sends `state` here, so a refusal that carries one is Google's.
  if (!token && !(answer.has("error") && answer.has("state"))) return;

  window.history.replaceState(window.history.state, "", pathname + search);

  let asked: { state?: unknown; nonce?: unknown } | null = null;
  try {
    asked = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked, or not our value: treated as not asked for */
  }
  if (!asked || typeof asked.state !== "string" || typeof asked.nonce !== "string" || answer.get("state") !== asked.state) {
    pending = { ok: false, reason: "unexpected" };
  } else if (token) {
    pending = { ok: true, token, nonce: asked.nonce };
  } else {
    pending = { ok: false, reason: answer.get("error") === "access_denied" ? "denied" : "unexpected" };
  }
};

/** Google's answer, once: reading it forgets it. */
export const takeGoogleAnswer = (): GoogleAnswer | null => {
  const answer = pending;
  pending = null;
  return answer;
};
