"use client";

/**
 * The messenger entry point and auth gate.
 *
 * Three states, decided from session and profile:
 *
 *   no session                    → auth screen
 *   session, no username claimed  → username onboarding
 *   session and a profile         → messenger
 *
 * The /app route is deliberately locked to the browser viewport.
 *
 * Mobile Safari must be able to scroll WITHRA vertically where needed, but
 * the application surface itself must never become a horizontally draggable
 * document.
 */

import {
  AuthScreen,
  UsernameOnboarding,
} from "@/components/app/AuthScreen";

import { Messenger } from "@/components/app/Messenger";
import { WithraMark } from "@/components/Brand";

import {
  ErrorState,
  Spinner,
} from "@/components/ui";

import { useSession } from "@/lib/session";

import {
  isSupabaseConfigured,
} from "@/lib/supabase";

export default function AppPage() {
  /*
   * Keep the entire WITHRA application attached to the visual viewport.
   *
   * The direct-child overflow rule is important for the auth/onboarding
   * screens: those surfaces scroll vertically, but must never become
   * horizontal scroll containers on Mobile Safari.
   */
  return (
    <main
      className="
        fixed
        inset-x-0
        top-0
        h-dvh
        w-full
        max-w-full
        overflow-hidden
        overscroll-none
        bg-canvas
        touch-pan-y
        [&>*]:min-w-0
        [&>*]:max-w-full
        [&>*]:overflow-x-hidden
      "
    >
      {isSupabaseConfigured() ? (
        <Gate />
      ) : (
        <div className="grid h-full w-full min-w-0 place-items-center overflow-hidden px-5">
          <ErrorState
            title="WITHRA is not configured"
            message="Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in web/.env.local, then reload."
          />
        </div>
      )}
    </main>
  );
}

function Gate() {
  const {
    initialising,
    session,
    profileStatus,
    isOnboarded,
  } = useSession();

  if (initialising) {
    return (
      <div className="grid h-full w-full min-w-0 place-items-center overflow-hidden">
        <div className="flex flex-col items-center gap-4">
          <WithraMark size={52} />

          <span className="flex items-center gap-2 text-footnote text-ink-400">
            <Spinner />
            Opening WITHRA
          </span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  /*
   * Wait for the first profile resolution before deciding about onboarding.
   * Otherwise a slow fetch would briefly show the username screen to someone
   * who already has one.
   */
  if (
    profileStatus === "idle" ||
    profileStatus === "loading"
  ) {
    return (
      <div className="grid h-full w-full min-w-0 place-items-center overflow-hidden">
        <span className="flex items-center gap-2 text-footnote text-ink-400">
          <Spinner />
          Loading your profile
        </span>
      </div>
    );
  }

  if (
    profileStatus === "ready" &&
    !isOnboarded
  ) {
    return <UsernameOnboarding />;
  }

  /*
   * Signed in, and either onboarded or unable to confirm.
   * Either way the messenger is the right place; it surfaces the profile
   * error itself.
   */
  return <Messenger />;
}