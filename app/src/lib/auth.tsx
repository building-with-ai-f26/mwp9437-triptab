import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { arrivedFromOAuth, isConfigured, storedUser, supabase, supabaseKey, supabaseUrl } from "./supabase";
import { identify, track } from "./analytics";
import { emailStillUnproven, wrongPasswordMessage } from "./signIn";
import { clearSaved, SAVED_AFTER_MS } from "./saved";
import { keepAppForOffline } from "./homeScreen";

interface AuthState {
  user: User | null;
  ready: boolean;
  signUp: (name: string, email: string, password: string) => Promise<string | null>;
  signIn: (email: string, password: string) => Promise<string | null>;
  /** Whether this project has Google sign-in turned on (Supabase, Sign In / Providers). */
  googleEnabled: boolean;
  /** True once we know whether Google sign-in is on, so the form doesn't flash the email fields first. */
  signInOptionsKnown: boolean;
  /** Leaves for Google; the browser comes back to `returnPath` on this site, signed in. */
  signInWithGoogle: (returnPath: string) => Promise<string | null>;
  /** Signs out here, then opens Google's list of accounts to pick a different one. */
  switchGoogle: () => Promise<string | null>;
  /** This account can sign in with Google (Google sign-in, or Google linked to it). */
  hasGoogle: boolean;
  /**
   * Links Google to this account (C19, Mike's call 11/20), so Google signs in here instead of making a
   * second account. Leaves for Google and comes back to `returnPath`.
   */
  linkGoogle: (returnPath: string) => Promise<string | null>;
  /** Emails a link to /reset-password. Says nothing about whether the account exists. */
  sendPasswordReset: (email: string) => Promise<string | null>;
  /** Sets a new password for whoever is signed in (after a reset link, the person it was sent to). */
  setNewPassword: (password: string) => Promise<string | null>;
  /**
   * An email-and-password account whose "Confirm your email" link hasn't been opened yet (C6,
   * 11/18). Set only by the server; Google sign-ins and older accounts are never pending.
   */
  emailPending: boolean;
  /** Emails a fresh confirmation link; the answer is a line to show. */
  resendConfirm: () => Promise<{ ok: boolean; message: string }>;
  /** Re-reads the account from the server, after the link was opened (on this device or another). */
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

/**
 * Google always shows its list of accounts (Mike's 12/23 report). Without this it signs straight back in
 * with the last one used, so a wrong pick can't be undone by signing out.
 */
const ASK_WHICH_ACCOUNT = { prompt: "select_account" };

const AuthContext = createContext<AuthState | null>(null);

/** The display name someone signed up with. */
export function nameOf(user: User | null): string {
  const n = user?.user_metadata?.name;
  return typeof n === "string" && n.trim() ? n.trim() : (user?.email?.split("@")[0] ?? "");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  // Signed in, but the session can't be renewed without a connection (12/22): enough to open the
  // saved copy of the last trip. A real session takes over as soon as there is one.
  const [offlineUser, setOfflineUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!isConfigured);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [signInOptionsKnown, setSignInOptionsKnown] = useState(!isConfigured);

  // Google sign-in shows only where it is turned on, so a project without it never shows a dead button.
  useEffect(() => {
    if (!isConfigured) return;
    fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseKey } })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => setGoogleEnabled(Boolean(s?.external?.google)))
      .catch(() => setGoogleEnabled(false))
      .finally(() => setSignInOptionsKnown(true));
  }, []);

  useEffect(() => {
    if (!isConfigured) return;
    /** The client's answer. "Nobody" while the session is still on the device means it couldn't be renewed. */
    const apply = (s: Session | null, signedOut = false) => {
      const kept = s || signedOut ? null : storedUser();
      setSession(s);
      setOfflineUser(kept);
      identify(s?.user.id ?? kept?.id ?? null);
      if (s) {
        clearSaved(s.user.id);
        keepAppForOffline();
      } else if (!kept) clearSaved();
    };
    // Renewing a session retries for a while with no connection: don't hold the app on a spinner.
    const openAnyway = () => {
      const kept = storedUser();
      if (!kept) return;
      setOfflineUser(kept);
      setReady(true);
    };
    const timer = navigator.onLine ? window.setTimeout(openAnyway, SAVED_AFTER_MS) : undefined;
    if (!navigator.onLine) openAnyway();
    supabase.auth.getSession().then(({ data }) => {
      window.clearTimeout(timer);
      apply(data.session);
      setReady(true);
      // Back from Google: count it like any sign-in, or as a sign-up when the account is brand new.
      const u = data.session?.user;
      if (arrivedFromOAuth && u && new URLSearchParams(window.location.search).get("linked") === "google") {
        track("google linked", { ok: Boolean(u.identities?.some((i) => i.provider === "google")) });
      } else if (arrivedFromOAuth && u) {
        const isNew = Date.now() - new Date(u.created_at).getTime() < 2 * 60_000;
        track(isNew ? "signed up" : "signed in", { method: "google" });
      }
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => apply(s, event === "SIGNED_OUT"));
    return () => {
      window.clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return error.message === "Invalid login credentials" ? wrongPasswordMessage(googleEnabled) : error.message;
    track("signed in");
    return null;
  };

  /**
   * Accounts are created by the `sign-up` Edge Function, which marks the email confirmed so no
   * email is sent (see Plan.md, "Sign-in method"); then we sign in with the password.
   */
  const signUp = async (name: string, email: string, password: string) => {
    const { data, error } = await supabase.functions.invoke("sign-up", {
      body: { name: name.trim(), email: email.trim(), password },
    });
    if (error) {
      let message = "Couldn't create the account. Try again.";
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error) message = body.error;
      } catch {
        // keep the generic message
      }
      return message;
    }
    if (!data?.ok) return "Couldn't create the account. Try again.";
    const err = await signIn(email, password);
    if (!err) track("signed up");
    return err;
  };

  const signInWithGoogle = async (returnPath: string) => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${returnPath}`, queryParams: ASK_WHICH_ACCOUNT },
    });
    return error ? "Couldn't reach Google. Try again, or use your email." : null;
  };

  const linkGoogle = async (returnPath: string) => {
    const { error } = await supabase.auth.linkIdentity({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${returnPath}`, queryParams: ASK_WHICH_ACCOUNT },
    });
    if (!error) return null;
    if (/manual linking/i.test(error.message) || (error as { code?: string }).code === "manual_linking_disabled") {
      return "Linking Google isn't turned on yet. Try again later.";
    }
    return "Couldn't reach Google. Try again.";
  };

  const sendPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (!error) return null;
    if (error.status === 429 || /rate limit/i.test(error.message)) return "Too many reset emails just now. Try again in an hour.";
    return "Couldn't send the email. Check the address and try again.";
  };

  const setNewPassword = async (password: string) => {
    if (password.length < 8 || password.length > 72) return "Use a password of 8 to 72 characters.";
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) return null;
    if (/different from the old/i.test(error.message)) return "That's your current password. Pick a new one.";
    return "Couldn't save the new password. Ask for a new reset link and try again.";
  };

  const resendConfirm = async () => {
    const { data, error } = await supabase.functions.invoke("confirm-email", { body: { action: "resend" } });
    if (error) {
      let message = "Couldn't send it just now. Try again in a bit.";
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error) message = body.error;
      } catch {
        // keep the generic message
      }
      return { ok: false, message };
    }
    if (data?.already) return { ok: true, message: "Your email is already confirmed." };
    if (data?.code === "reserved") return { ok: false, message: "That address can't get email. Sign up with a real one to confirm it." };
    track("confirm email resent");
    return { ok: true, message: "Sent. Check your inbox, and your spam folder." };
  };

  const refreshUser = async () => {
    await supabase.auth.refreshSession();
  };

  const signOut = async () => {
    // First, so nothing of the trip stays on a shared phone whatever happens next.
    clearSaved();
    const { error } = await supabase.auth.signOut();
    // With no connection that leaves you signed in; this signs this device out regardless.
    if (error) await supabase.auth.signOut({ scope: "local" });
  };

  const switchGoogle = async () => {
    // Checked first: signed out with no connection, there would be no way back in.
    if (!navigator.onLine) return "No connection. Switch accounts once you're back online.";
    await signOut();
    return signInWithGoogle("/sign-in?next=%2Ftrips");
  };

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? offlineUser,
        ready,
        signUp,
        signIn,
        googleEnabled,
        signInOptionsKnown,
        signInWithGoogle,
        hasGoogle: Boolean(session?.user?.identities?.some((i) => i.provider === "google")),
        switchGoogle,
        linkGoogle,
        sendPasswordReset,
        setNewPassword,
        emailPending: emailStillUnproven(session?.user),
        resendConfirm,
        refreshUser,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
