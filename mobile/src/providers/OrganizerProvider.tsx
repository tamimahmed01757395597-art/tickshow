import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, type AppStateStatus } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { fetchAuthorization, type AppAuthorization } from "@/lib/organizer";

type AuthorizationState = "checking" | "authorized" | "unauthorized" | "error";
type OrganizerContextValue = {
  session: Session | null;
  authorization: AppAuthorization | null;
  authorizationState: AuthorizationState;
  configured: boolean;
  loading: boolean;
  error: string | null;
  refreshAuthorization: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
};

const Context = createContext<OrganizerContextValue | null>(null);

export function OrganizerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authorization, setAuthorization] = useState<AppAuthorization | null>(null);
  const [authorizationState, setAuthorizationState] = useState<AuthorizationState>("checking");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);

  const refreshAuthorization = useCallback(async () => {
    if (!sessionRef.current) {
      setAuthorization(null);
      setAuthorizationState("unauthorized");
      return;
    }
    setAuthorizationState("checking");
    try {
      const result = await fetchAuthorization();
      setAuthorization(result);
      setAuthorizationState(result.authorized ? "authorized" : "unauthorized");
      setError(null);
    } catch {
      setAuthorizationState("error");
      setError("Organizer access could not be verified. Check your connection and retry.");
    }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      setLoading(false);
      setAuthorizationState("error");
      setError("Add your Supabase URL and public anon key to mobile/.env before running the app.");
      return;
    }
    let active = true;
    const check = async (activeSession: Session | null) => {
      if (!active) return;
      sessionRef.current = activeSession;
      setSession(activeSession);
      setAuthorization(null);
      if (!activeSession) {
        setAuthorizationState("unauthorized");
        setLoading(false);
        return;
      }
      try {
        const result = await fetchAuthorization();
        if (!active) return;
        setAuthorization(result);
        setAuthorizationState(result.authorized ? "authorized" : "unauthorized");
        setError(null);
      } catch {
        if (active) {
          setAuthorizationState("error");
          setError("Organizer access could not be verified. Check your connection and retry.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void supabase.auth.getSession().then(({ data }) => check(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      sessionRef.current = nextSession;
      setSession(nextSession);
      setAuthorization(null);
      setAuthorizationState(nextSession ? "checking" : "unauthorized");
      setTimeout(() => { void check(nextSession); }, 0);
    });
    const appStateListener = AppState.addEventListener("change", (state: AppStateStatus) => {
      if (state === "active" && sessionRef.current) void refreshAuthorization();
    });
    const interval = setInterval(() => {
      if (sessionRef.current) void refreshAuthorization();
    }, 60_000);
    return () => {
      active = false;
      listener.subscription.unsubscribe();
      appStateListener.remove();
      clearInterval(interval);
    };
  }, [refreshAuthorization]);

  const value = useMemo<OrganizerContextValue>(() => ({
    session,
    authorization,
    authorizationState,
    configured: supabaseConfigured,
    loading,
    error,
    refreshAuthorization,
    signIn: async (email, password) => {
      setError(null);
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
    },
    signOut: async () => {
      await supabase.auth.signOut();
      sessionRef.current = null;
      setSession(null);
      setAuthorization(null);
      setAuthorizationState("unauthorized");
    },
    sendPasswordReset: async (email) => {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: "tickshoworganizer://reset-password",
      });
      if (resetError) throw resetError;
    },
    updatePassword: async (password) => {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
    },
  }), [authorization, authorizationState, error, loading, refreshAuthorization, session]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useOrganizer() {
  const value = useContext(Context);
  if (!value) throw new Error("useOrganizer must be used inside OrganizerProvider.");
  return value;
}
