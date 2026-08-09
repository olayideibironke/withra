"use client";

/**
 * Session and profile state for the web messenger.
 *
 * Same invariant as mobile: **a failed profile fetch is not a sign-out.** Session
 * and profile are tracked separately, so a dropped request leaves the user
 * authenticated with a retry available rather than bouncing them to a login form.
 */

import type { Session } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getSupabase } from "./supabase";
import type { AsyncStatus, Profile } from "./types";

type SessionContextValue = {
  initialising: boolean;
  session: Session | null;
  userId: string | null;
  email: string | null;

  profile: Profile | null;
  profileStatus: AsyncStatus;
  profileError: string | null;
  isOnboarded: boolean;

  reloadProfile: () => void;
  applyProfile: (next: Profile) => void;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

const PROFILE_SELECT = "id, username, display_name, avatar_url, deleted_at";
const RETRY_DELAYS = [600, 1400];

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function SessionProvider({ children }: { children: ReactNode }) {
  const [initialising, setInitialising] = useState(true);
  const [session, setSession] = useState<Session | null>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileStatus, setProfileStatus] = useState<AsyncStatus>("idle");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const userId = session?.user.id ?? null;

  /** Guards against a stale fetch resolving after the signed-in user changed. */
  const requestRef = useRef(0);

  useEffect(() => {
    let active = true;
    const supabase = getSupabase();

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) {
          return;
        }

        setSession(data.session);
        setInitialising(false);
      })
      .catch(() => {
        if (active) {
          setInitialising(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);

      if (!nextSession) {
        setProfile(null);
        setProfileStatus("idle");
        setProfileError(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      return;
    }

    const requestId = requestRef.current + 1;
    requestRef.current = requestId;

    let active = true;
    const isCurrent = () => active && requestRef.current === requestId;

    const load = async () => {
      setProfileStatus((current) => (current === "ready" ? "ready" : "loading"));
      setProfileError(null);

      let lastError = "WITHRA could not load your profile.";

      for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt += 1) {
        const { data, error } = await getSupabase()
          .from("profiles")
          .select(PROFILE_SELECT)
          .eq("id", userId)
          .maybeSingle<Profile>();

        if (!isCurrent()) {
          return;
        }

        if (!error && data) {
          setProfile(data);
          setProfileStatus("ready");
          setProfileError(null);
          return;
        }

        lastError = error
          ? error.message
          : "Your account exists, but your profile is still being prepared.";

        if (attempt < RETRY_DELAYS.length) {
          await wait(RETRY_DELAYS[attempt]);
        }
      }

      if (isCurrent()) {
        setProfileStatus("error");
        setProfileError(lastError);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [reloadToken, userId]);

  const reloadProfile = useCallback(() => {
    setReloadToken((current) => current + 1);
  }, []);

  const applyProfile = useCallback((next: Profile) => {
    setProfile(next);
    setProfileStatus("ready");
    setProfileError(null);
  }, []);

  const signOut = useCallback(async () => {
    setProfile(null);
    setProfileStatus("idle");
    setProfileError(null);

    await getSupabase().auth.signOut();
    setSession(null);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      initialising,
      session,
      userId,
      email: session?.user.email ?? null,
      profile,
      profileStatus,
      profileError,
      isOnboarded: Boolean(profile?.username) && !profile?.deleted_at,
      reloadProfile,
      applyProfile,
      signOut,
    }),
    [
      applyProfile,
      initialising,
      profile,
      profileError,
      profileStatus,
      reloadProfile,
      session,
      signOut,
      userId,
    ]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);

  if (!context) {
    throw new Error("useSession must be used inside a SessionProvider.");
  }

  return context;
}

/** Narrows `userId` to a string for components behind the auth gate. */
export function useAuthenticatedSession() {
  const context = useSession();

  if (!context.userId) {
    throw new Error(
      "useAuthenticatedSession was used outside an authenticated view."
    );
  }

  return { ...context, userId: context.userId };
}
