import React, { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/data/client";
import type { AuthResponse, AuthTokenResponsePassword, User, UserResponse } from "@supabase/supabase-js";
import { isAbortError } from "@/lib/utils";
import { detectLanguage, localizedPath, stripLanguage } from "@/lib/locale";
import { allowDraftWrites, blockDraftWrites, clearNoteDrafts, clearStoryDrafts } from "@/lib/story-draft";
import { noteSignOut, rememberReturnPath } from "@/lib/return-path";
import { canUseOwnAddress, prepareGoogleSignIn } from "@/lib/google-sign-in";
import { endSession } from "@/lib/sign-out";

/**
 * Keeps the page the reader is on as the place to return to after signing
 * in (see lib/return-path). Read from window.location because this provider
 * sits above the Router; the /ro prefix comes off, since the Router adds it
 * back. On the sign-in pages themselves there is nothing to keep, and an
 * earlier page already kept stays as it is.
 */
const rememberHere = () => {
  const { pathname, search, hash } = window.location;
  const path = stripLanguage(pathname);
  if (/^\/(?:auth|reset-password)(?:\/|$)/.test(path)) return;
  rememberReturnPath(path + search + hash);
};

// Extended user type that includes our custom profile fields
interface ExtendedUser extends User {
  displayName?: string;
  avatarUrl?: string;
  emailVerified?: boolean;
}

type UserRole = 'admin' | 'writer' | 'reader';
const VALID_ROLES: readonly UserRole[] = ['admin', 'writer', 'reader'] as const;

interface AuthContextType {
  user: ExtendedUser | null;
  role: UserRole | 'guest';
  isLoading: boolean;
  isAdmin: boolean;
  isWriter: boolean;
  isEmailVerified: boolean;
  isRecoveryMode: boolean;
  login: () => void;
  logout: () => void;
  signUp: (params: { email: string; password: string; displayName: string; metadata?: Record<string, unknown> }) => Promise<AuthResponse>;
  signIn: (email: string, password: string) => Promise<AuthTokenResponsePassword>;
  signInWithGoogle: () => Promise<{ error: Error | null }>;
  sendVerification: (email?: string) => Promise<AuthResponse | void>;
  sendPasswordReset: (email: string) => Promise<{ data: object | null; error: Error | null }>;
  confirmPasswordReset: (newPassword: string) => Promise<UserResponse>;
  refreshUser: () => Promise<void>;
  enterRecoveryMode: () => void;
  exitRecoveryMode: (options?: { signOut?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const RECOVERY_MODE_STORAGE_KEY = "rostory_recovery_mode";

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<ExtendedUser | null>(null);
  const [role, setRole] = useState<'admin' | 'writer' | 'reader' | 'guest'>('guest');
  const [isLoading, setIsLoading] = useState(true);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    // Guarded like every other storage access in the app (persistRecoveryMode
    // below, main.tsx, App.tsx): merely *reading* sessionStorage throws a
    // SecurityError in browsers configured to block site data. This runs in a
    // useState initializer inside AuthProvider, which sits above the router
    // and above every ErrorBoundary — so an uncaught throw here takes down the
    // whole mount and renders a blank page rather than degrading. Not being
    // able to read the flag just means we don't resume a recovery session.
    try {
      return window.sessionStorage.getItem(RECOVERY_MODE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const mountedRef = React.useRef(true);
  const userRef = React.useRef<ExtendedUser | null>(null);
  // Abort controller ref to cancel stale profile/role fetches when a new auth event arrives
  const fetchControllerRef = React.useRef<AbortController | null>(null);
  // Tracks whether setIsLoading(false) was actually called (not just that a callback fired)
  const loadingResolvedRef = React.useRef(false);

  const resolveLoading = () => {
    loadingResolvedRef.current = true;
    setIsLoading(false);
  };

  const persistRecoveryMode = (enabled: boolean) => {
    setIsRecoveryMode(enabled);
    if (typeof window === "undefined") return;
    try {
      if (enabled) {
        window.sessionStorage.setItem(RECOVERY_MODE_STORAGE_KEY, "1");
      } else {
        window.sessionStorage.removeItem(RECOVERY_MODE_STORAGE_KEY);
      }
    } catch {
      // Ignore sessionStorage errors (private mode / browser policy)
    }
  };

  const enterRecoveryMode = () => {
    persistRecoveryMode(true);
  };

  const exitRecoveryMode = async (options?: { signOut?: boolean }) => {
    persistRecoveryMode(false);
    if (options?.signOut) {
      await endSession(supabase.auth);
    }
  };

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    mountedRef.current = true;
    loadingResolvedRef.current = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mountedRef.current) return;

      // TOKEN_REFRESHED only renews the JWT — the user/role haven't changed.
      // Re-fetching on every token refresh causes transient DB errors that
      // silently downgrade role to 'reader'.
      if (event === 'TOKEN_REFRESHED') {
        if (!session?.user) return;
        // Still resolve loading if this is the first event we receive
        if (!loadingResolvedRef.current || !userRef.current) {
          // User is authenticated — just resolve with current state
          setUser(prev => prev ?? {
            ...session.user,
            displayName: session.user.user_metadata?.display_name || '',
            avatarUrl: session.user.user_metadata?.avatar_url || '',
            emailVerified: !!session.user.email_confirmed_at
          } as ExtendedUser);
          void handleUserAuthenticated(session.user);
          return;
        }

        setUser(prev => {
          const fallbackDisplayName =
            session.user.user_metadata?.display_name ||
            session.user.user_metadata?.full_name ||
            '';
          const fallbackAvatarUrl = session.user.user_metadata?.avatar_url || '';

          if (!prev) {
            return {
              ...session.user,
              displayName: fallbackDisplayName,
              avatarUrl: fallbackAvatarUrl,
              emailVerified: !!session.user.email_confirmed_at
            } as ExtendedUser;
          }

          return {
            ...prev,
            ...session.user,
            displayName: prev.displayName || fallbackDisplayName,
            // Not the Google picture again: the reader may have removed theirs.
            avatarUrl: prev.avatarUrl,
            emailVerified: !!session.user.email_confirmed_at
          };
        });
        return;
      }

      if (session?.user) {
        void handleUserAuthenticated(session.user);
      } else {
        fetchControllerRef.current?.abort();
        fetchControllerRef.current = null;
        persistRecoveryMode(false);
        setUser(null);
        setRole('guest');
        resolveLoading();
      }
    });

    // Safety fallback: if loading hasn't resolved within 3s
    // (known Supabase bug where onAuthStateChange can hang intermittently),
    // try getSession() directly to unblock the UI.
    const fallbackTimer = setTimeout(async () => {
      if (loadingResolvedRef.current || !mountedRef.current) return;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (loadingResolvedRef.current || !mountedRef.current) return;
        if (session?.user) {
          await handleUserAuthenticated(session.user);
        } else {
          setUser(null);
          setRole('guest');
          resolveLoading();
        }
      } catch (error) {
        if (!mountedRef.current || loadingResolvedRef.current) return;
        if (!isAbortError(error)) {
          console.warn("Auth session fallback failed:", error);
        }
        // Let the hard timer handle total init stalls so we don't unblock
        // as guest while a real auth restore is still racing in the background.
      }
    }, 3000);

    // Hard safety: if nothing resolved after 10s AND no fetch is in progress,
    // force loading off. If a fetch IS active, its own 10s timeout handles it.
    const hardTimer = setTimeout(() => {
      if (!loadingResolvedRef.current && mountedRef.current && !fetchControllerRef.current) {
        resolveLoading();
      }
    }, 10000);

    return () => {
      mountedRef.current = false;
      clearTimeout(fallbackTimer);
      clearTimeout(hardTimer);
      fetchControllerRef.current?.abort();
      subscription.unsubscribe();
    };
    // Auth bootstrap must run exactly once on mount. handleUserAuthenticated
    // is intentionally not in deps — re-subscribing onAuthStateChange on
    // every render would tear down/recreate listeners and lose events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUserAuthenticated = async (supabaseUser: User) => {
    if (!supabaseUser || !mountedRef.current) return;
    allowDraftWrites();

    // Cancel any previous in-flight profile/role fetch
    fetchControllerRef.current?.abort();

    // Build fallback user from auth metadata (for immediate display name etc.)
    const fallbackUser: ExtendedUser = {
      ...supabaseUser,
      displayName: supabaseUser.user_metadata?.display_name || supabaseUser.user_metadata?.full_name || '',
      avatarUrl: supabaseUser.user_metadata?.avatar_url || '',
      emailVerified: !!supabaseUser.email_confirmed_at
    };

    // Set user immediately so components can show the user's name/avatar,
    // but KEEP isLoading true — the role hasn't been resolved yet.
    // Setting isLoading=false before the role is known causes the app to
    // briefly render with role='guest', which redirects admin users away from /admin.
    if (mountedRef.current) {
      setUser(fallbackUser);
    }

    // Fetch profile + role, then mark loading as complete
    const controller = new AbortController();
    fetchControllerRef.current = controller;

    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    try {
      timeoutId = setTimeout(() => controller.abort(), 10000);

      const [profileRes, firstRoleRes] = await Promise.all([
        supabase.from('profiles').select('id, display_name, avatar_url').eq('id', supabaseUser.id).abortSignal(controller.signal).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', supabaseUser.id).abortSignal(controller.signal).maybeSingle()
      ]);

      // One failed lookup must not make an editor a reader: the desk's routes
      // send a reader to the home page the moment loading ends. So on the
      // first load, ask once more before deciding.
      let roleRes = firstRoleRes;
      if (roleRes.error && !loadingResolvedRef.current && !controller.signal.aborted) {
        await new Promise((resolve) => window.setTimeout(resolve, 600));
        if (controller.signal.aborted || !mountedRef.current) return;
        roleRes = await supabase.from('user_roles').select('role').eq('user_id', supabaseUser.id).abortSignal(controller.signal).maybeSingle();
      }

      // If this fetch was aborted (a newer event superseded it), don't apply stale results
      if (controller.signal.aborted || !mountedRef.current) return;

      // Log query errors so permission issues aren't silently swallowed
      if (profileRes?.error) {
        console.warn("Error fetching profile:", profileRes.error.message);
      }
      if (roleRes?.error) {
        console.warn("Error fetching user role:", roleRes.error.message);
      }

      const profile = profileRes?.data;
      const userRoleData = roleRes?.data;

      const extendedUser: ExtendedUser = {
        ...supabaseUser,
        displayName: profile?.display_name || fallbackUser.displayName,
        // The profile starts with the Google picture. Once there is one, its
        // empty picture means the reader took it away.
        avatarUrl: profile ? profile.avatar_url || '' : fallbackUser.avatarUrl,
        emailVerified: !!supabaseUser.email_confirmed_at
      };

      setUser(extendedUser);

      if (userRoleData?.role) {
        // Got a valid role from the DB
        const fetchedRole = userRoleData.role as string;
        setRole(VALID_ROLES.includes(fetchedRole as UserRole) ? (fetchedRole as UserRole) : 'reader');
      } else if (roleRes?.error) {
        // Role query failed (RLS / transient error) — don't silently downgrade.
        // On initial load (no previous role), default to 'reader'.
        // On subsequent loads, keep current role to avoid intermittent downgrades.
        if (!loadingResolvedRef.current) {
          setRole('reader');
        }
      } else {
        // No role entry and no error — user simply has no role row → 'reader'
        setRole('reader');
      }
    } catch (error) {
      if (isAbortError(error)) {
        // If this was a self-timeout abort (not replaced by a newer call),
        // default role on initial load and let finally resolve loading.
        if (mountedRef.current && fetchControllerRef.current === controller) {
          if (!loadingResolvedRef.current) setRole('reader');
        }
        return;
      }
      console.error("Error fetching user profile/role:", error);
      if (mountedRef.current && !loadingResolvedRef.current) {
        setRole('reader');
      }
    } finally {
      // Always clean up the timeout timer
      if (timeoutId) clearTimeout(timeoutId);
      // Only mark loading complete if this fetch wasn't superseded by a newer call.
      // fetchControllerRef still points to OUR controller = we're the active call.
      if (mountedRef.current && fetchControllerRef.current === controller) {
        fetchControllerRef.current = null;
        resolveLoading();
      }
    }
  };

  const login = () => {
    // Full document load rather than a router navigation (this hook sits
    // above the Router), so the locale prefix has to be re-applied by hand —
    // a Romanian reader sent to a bare "/auth" would land in English and,
    // worse, come back from the auth flow on the English side of the site.
    const language = detectLanguage(window.location.pathname);
    rememberHere();
    window.location.href = localizedPath(language, "/auth");
  };

  const logout = () => {
    persistRecoveryMode(false);
    // Unsaved story copies belong to the person who made them: a shared
    // computer shouldn't keep them for the next one (lib/story-draft).
    blockDraftWrites();
    clearStoryDrafts(user?.id);
    clearNoteDrafts();
    // Nor should it keep the page they were on, to return the next one to.
    noteSignOut();
    void endSession(supabase.auth);
  };

  /**
   * Absolute URL of the auth callback, in the locale the reader is currently
   * browsing — so a Romanian visitor who signs up, confirms an email or resets
   * a password comes back to /ro/auth/callback and stays on the Romanian side
   * of the site instead of being dropped into English mid-flow.
   *
   * Derived from window.location rather than useLanguage() so it is correct
   * regardless of where this provider sits relative to the Router.
   *
   * IMPORTANT: every URL this can produce must be in the Supabase project's
   * allowlist (Authentication -> URL Configuration -> Redirect URLs), or
   * Supabase silently refuses the redirect and the flow dead-ends. That is
   * both origins x both locales:
   *   https://therostory.com/auth/callback      http://localhost:3000/auth/callback
   *   https://therostory.com/ro/auth/callback   http://localhost:3000/ro/auth/callback
   * A wildcard entry such as http://localhost:3000/** covers the dev pair.
   */
  const callbackUrl = (search = ""): string => {
    const language = detectLanguage(window.location.pathname);
    return `${window.location.origin}${localizedPath(language, "/auth/callback")}${search}`;
  };

  const signUp = async (params: { email: string; password: string; displayName: string; metadata?: Record<string, unknown> }): Promise<AuthResponse> => {
    const { email, password, displayName, metadata } = params;
    return supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: callbackUrl(),
        data: {
          display_name: displayName,
          ...metadata
        }
      }
    });
  };

  const signIn = (email: string, password: string) =>
    supabase.auth.signInWithPassword({ email, password });

  const signInWithGoogle = async (): Promise<{ error: Error | null }> => {
    // From the account menu on any page, Google brings the reader back to
    // /auth/callback; that page then returns them here.
    rememberHere();
    if (canUseOwnAddress()) {
      try {
        window.location.assign(await prepareGoogleSignIn(callbackUrl(), detectLanguage(window.location.pathname)));
        return { error: null };
      } catch (error) {
        return { error: error instanceof Error ? error : new Error("Google sign-in could not start") };
      }
    }
    return supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl() }
    });
  };

  const sendVerification = async (email?: string): Promise<AuthResponse | void> => {
    // Resend the confirmation email. Accepts an explicit email so the
    // post-signup screen and the "Email not confirmed" login fallback
    // can both call this without a logged-in user. Defaults to the
    // current user's email for the in-app banner case.
    const targetEmail = email ?? user?.email;
    if (!targetEmail) return;
    return supabase.auth.resend({
      type: 'signup',
      email: targetEmail,
      options: { emailRedirectTo: callbackUrl() }
    });
  };

  const sendPasswordReset = (email: string) => {
    return supabase.auth.resetPasswordForEmail(email, {
      // Preserve intent so the callback can reliably route to the password reset UI
      // even if Supabase provides recovery metadata in the URL hash or omits `type`.
      redirectTo: callbackUrl("?flow=recovery")
    });
  };

  const confirmPasswordReset = (newPassword: string) => {
    // Supabase handles reset via the magic link session — user already has a valid session
    // from the callback redirect, so we just update the password directly
    return supabase.auth.updateUser({ password: newPassword });
  };

  const refreshUser = async () => {
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (authUser) {
      await handleUserAuthenticated(authUser);
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      role,
      isLoading,
      isAdmin: role === 'admin',
      isWriter: role === 'writer',
      isEmailVerified: !!user?.emailVerified,
      isRecoveryMode,
      login,
      logout,
      signUp,
      signIn,
      signInWithGoogle,
      sendVerification,
      sendPasswordReset,
      confirmPasswordReset,
      refreshUser,
      enterRecoveryMode,
      exitRecoveryMode
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
