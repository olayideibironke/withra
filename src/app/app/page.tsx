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
 * A profile that *fails to load* does not fall back to the auth screen. The user
 * stays in the messenger, which reports the failure and offers a retry while the
 * conversation list — driven by RLS, not by the profile — keeps working. That is
 * the specific regression this gate is written to avoid.
 */

import { AuthScreen, UsernameOnboarding } from "@/components/app/AuthScreen";
import { Messenger } from "@/components/app/Messenger";
import { WithraMark } from "@/components/Brand";
import { ErrorState, Spinner } from "@/components/ui";
import { useSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function AppPage() {
  // Rendered before anything touches the client, so a missing key produces a
  // clear explanation rather than a thrown error in a blank page.
  if (!isSupabaseConfigured()) {
    return (
      <div className="grid h-full place-items-center px-5">
        <ErrorState
          title="WITHRA is not configured"
          message="Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in web/.env.local, then reload."
        />
      </div>
    );
  }

  return <Gate />;
}

function Gate() {
  const { initialising, session, profileStatus, isOnboarded } = useSession();

  if (initialising) {
    return (
      <div className="grid h-full place-items-center">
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

  // Wait for the first profile resolution before deciding about onboarding —
  // otherwise a slow fetch would briefly show the username screen to someone who
  // already has one.
  if (profileStatus === "idle" || profileStatus === "loading") {
    return (
      <div className="grid h-full place-items-center">
        <span className="flex items-center gap-2 text-footnote text-ink-400">
          <Spinner />
          Loading your profile
        </span>
      </div>
    );
  }

  if (profileStatus === "ready" && !isOnboarded) {
    return <UsernameOnboarding />;
  }

  // Signed in, and either onboarded or unable to confirm. Either way the
  // messenger is the right place; it surfaces the profile error itself.
  return <Messenger />;
}
