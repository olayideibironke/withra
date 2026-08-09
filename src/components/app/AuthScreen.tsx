"use client";

/**
 * Sign in, create account, and username onboarding.
 *
 * All three live in one component because they are one continuous flow with one
 * layout, and splitting them across routes would mean a navigation between
 * "submitted the form" and "the session exists".
 */

import Link from "next/link";
import { useRef, useState } from "react";

import { BrandLockup } from "@/components/Brand";
import { Banner, Button, Spinner, TextField } from "@/components/ui";
import { useSession } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";
import {
  USERNAME_HINT,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  isUsernameTakenError,
  sanitiseUsernameInput,
  validateUsername,
} from "@/lib/username";

const MINIMUM_PASSWORD_LENGTH = 8;

export function AuthScreen() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");

  return (
    <div className="grid h-full place-items-center overflow-y-auto px-5 py-10">
      <div className="w-full max-w-sm">
        <Link href="/" aria-label="WITHRA home">
          <BrandLockup size={36} />
        </Link>

        {mode === "sign-in" ? (
          <SignInForm onSwitch={() => setMode("sign-up")} />
        ) : (
          <SignUpForm onSwitch={() => setMode("sign-in")} />
        )}
      </div>
    </div>
  );
}

function SignInForm({ onSwitch }: { onSwitch: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    setFormError(null);
    setEmailError(null);
    setPasswordError(null);

    let invalid = false;

    if (!cleanEmail) {
      setEmailError("Enter your email address.");
      invalid = true;
    }

    if (!password) {
      setPasswordError("Enter your password.");
      invalid = true;
    }

    if (invalid) {
      return;
    }

    setSubmitting(true);

    const { error } = await getSupabase().auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      setSubmitting(false);

      // Supabase does not distinguish a wrong password from an unknown address,
      // and neither do we — confirming which emails have accounts would leak who
      // is on WITHRA.
      setFormError(
        error.message.toLowerCase().includes("invalid login")
          ? "That email and password do not match an account."
          : error.message
      );

      return;
    }

    // The session provider takes over from here. `submitting` stays set so the
    // button cannot be pressed twice during the transition.
  };

  return (
    <form onSubmit={submit} className="mt-8 flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl text-ink-900">Welcome back.</h1>

        <p className="text-[0.9375rem] text-ink-500">
          Sign in to pick up your conversations.
        </p>
      </div>

      {formError ? <Banner tone="error" message={formError} /> : null}

      <TextField
        label="Email"
        type="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
          setEmailError(null);
        }}
        error={emailError}
        placeholder="you@example.com"
        autoComplete="email"
        autoCapitalize="none"
        required
      />

      <TextField
        label="Password"
        type={reveal ? "text" : "password"}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setPasswordError(null);
        }}
        error={passwordError}
        autoComplete="current-password"
        required
        trailing={
          <button
            type="button"
            onClick={() => setReveal((current) => !current)}
            aria-label={reveal ? "Hide password" : "Show password"}
            className="rounded-md px-1 text-caption font-semibold text-violet-600"
          >
            {reveal ? "Hide" : "Show"}
          </button>
        }
      />

      <Button label="Sign in" type="submit" busy={submitting} fullWidth />

      <p className="text-center text-footnote text-ink-500">
        New to WITHRA?{" "}
        <button
          type="button"
          onClick={onSwitch}
          className="rounded-md font-semibold text-violet-600 underline-offset-2 hover:underline"
        >
          Create an account
        </button>
      </p>
    </form>
  );
}

function SignUpForm({ onSwitch }: { onSwitch: () => void }) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const cleanName = displayName.trim();
    const cleanEmail = email.trim().toLowerCase();

    setFormError(null);
    setNotice(null);
    setNameError(null);
    setEmailError(null);
    setPasswordError(null);

    let invalid = false;

    if (!cleanName) {
      setNameError("Enter the name you want people to see.");
      invalid = true;
    } else if (cleanName.length > 50) {
      setNameError("Names can be up to 50 characters.");
      invalid = true;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEmailError("Enter a valid email address.");
      invalid = true;
    }

    if (password.length < MINIMUM_PASSWORD_LENGTH) {
      setPasswordError(`Use at least ${MINIMUM_PASSWORD_LENGTH} characters.`);
      invalid = true;
    }

    if (invalid) {
      return;
    }

    setSubmitting(true);

    const { data, error } = await getSupabase().auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { display_name: cleanName } },
    });

    if (error) {
      setSubmitting(false);
      setFormError(error.message);
      return;
    }

    // No session means the project requires email confirmation. Say so plainly
    // rather than leaving a screen that looks like it failed.
    if (!data.session) {
      setSubmitting(false);
      setPassword("");
      setNotice(
        `Your account is created. Confirm your email at ${cleanEmail}, then sign in.`
      );
    }
  };

  return (
    <form onSubmit={submit} className="mt-8 flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl text-ink-900">Create your account.</h1>

        <p className="text-[0.9375rem] text-ink-500">
          A messenger for real conversations between people.
        </p>
      </div>

      {formError ? <Banner tone="error" message={formError} /> : null}

      {notice ? (
        <Banner
          tone="success"
          message={notice}
          action={{ label: "Go to sign in", onClick: onSwitch }}
        />
      ) : null}

      <TextField
        label="Name"
        value={displayName}
        onChange={(event) => {
          setDisplayName(event.target.value);
          setNameError(null);
        }}
        error={nameError}
        hint="The name people see in conversations."
        autoComplete="name"
        maxLength={50}
        required
      />

      <TextField
        label="Email"
        type="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
          setEmailError(null);
        }}
        error={emailError}
        placeholder="you@example.com"
        autoComplete="email"
        autoCapitalize="none"
        required
      />

      <TextField
        label="Password"
        type={reveal ? "text" : "password"}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setPasswordError(null);
        }}
        error={passwordError}
        hint={`At least ${MINIMUM_PASSWORD_LENGTH} characters.`}
        autoComplete="new-password"
        required
        trailing={
          <button
            type="button"
            onClick={() => setReveal((current) => !current)}
            aria-label={reveal ? "Hide password" : "Show password"}
            className="rounded-md px-1 text-caption font-semibold text-violet-600"
          >
            {reveal ? "Hide" : "Show"}
          </button>
        }
      />

      <Button label="Create account" type="submit" busy={submitting} fullWidth />

      <p className="text-caption leading-relaxed text-ink-400">
        Conversations on WITHRA are private between their members. AI is never
        part of a conversation unless you choose to add it.
      </p>

      <p className="text-center text-footnote text-ink-500">
        Already have an account?{" "}
        <button
          type="button"
          onClick={onSwitch}
          className="rounded-md font-semibold text-violet-600 underline-offset-2 hover:underline"
        >
          Sign in
        </button>
      </p>
    </form>
  );
}

/**
 * Username onboarding: the one step between having an account and using the
 * product. Availability is checked as you type, but the unique index decides at
 * claim time — so a failed check never blocks the attempt.
 */
export function UsernameOnboarding() {
  const { userId, profile, applyProfile, signOut } = useSession();

  const [username, setUsername] = useState("");
  const [availability, setAvailability] = useState<
    "idle" | "checking" | "available" | "taken" | "unknown"
  >("idle");
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ruleError = username.length > 0 ? validateUsername(username) : null;

  const handleChange = (raw: string) => {
    const next = sanitiseUsernameInput(raw);

    setUsername(next);
    setError(null);

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    if (next.length < USERNAME_MIN_LENGTH || validateUsername(next)) {
      setAvailability("idle");
      return;
    }

    setAvailability("checking");

    const checkId = checkRef.current + 1;
    checkRef.current = checkId;

    timerRef.current = setTimeout(async () => {
      const { data, error: lookupError } = await getSupabase()
        .from("profiles")
        .select("id")
        .eq("username", next)
        .maybeSingle();

      if (checkRef.current !== checkId) {
        return;
      }

      // Availability is advisory; the database is the authority at claim time.
      setAvailability(lookupError ? "unknown" : data ? "taken" : "available");
    }, 400);
  };

  const claim = async (event: React.FormEvent) => {
    event.preventDefault();

    if (claiming || !userId) {
      return;
    }

    const problem = validateUsername(username);

    if (problem) {
      setError(problem);
      return;
    }

    setClaiming(true);
    setError(null);

    const { data, error: updateError } = await getSupabase()
      .from("profiles")
      .update({ username })
      .eq("id", userId)
      .select("id, username, display_name, avatar_url, deleted_at")
      .single<Profile>();

    if (updateError) {
      setClaiming(false);

      if (isUsernameTakenError(updateError)) {
        setAvailability("taken");
        setError(`@${username} was just taken. Try another.`);
        return;
      }

      setError(updateError.message);
      return;
    }

    applyProfile(data);
  };

  const canClaim =
    !ruleError &&
    username.length >= USERNAME_MIN_LENGTH &&
    availability !== "taken" &&
    availability !== "checking";

  const greeting = profile?.display_name?.trim();

  return (
    <div className="grid h-full place-items-center overflow-y-auto px-5 py-10">
      <form onSubmit={claim} className="w-full max-w-sm" noValidate>
        <BrandLockup size={36} />

        <div className="mt-8 flex flex-col gap-2">
          <h1 className="text-3xl text-ink-900">Choose your username.</h1>

          <p className="text-[0.9375rem] text-ink-500">
            {greeting
              ? `Nice to meet you, ${greeting}. This is how people find you on WITHRA.`
              : "This is how people find you on WITHRA."}
          </p>
        </div>

        <div className="mt-6 flex flex-col gap-4">
          {error ? <Banner tone="error" message={error} /> : null}

          <TextField
            label="Username"
            value={username}
            onChange={(event) => handleChange(event.target.value)}
            error={ruleError}
            hint={USERNAME_HINT}
            prefix="@"
            placeholder="yourname"
            autoCapitalize="none"
            autoComplete="off"
            maxLength={USERNAME_MAX_LENGTH}
            autoFocus
            required
            trailing={availability === "checking" ? <Spinner /> : null}
          />

          {/* Availability stated as text, not colour alone. */}
          <p aria-live="polite" className="min-h-4 text-caption">
            {availability === "available" ? (
              <span className="text-success-500">@{username} is available.</span>
            ) : availability === "taken" ? (
              <span className="text-danger-600">
                @{username} is already taken.
              </span>
            ) : availability === "unknown" ? (
              <span className="text-ink-400">
                WITHRA could not check that name yet. You can still try to claim
                it.
              </span>
            ) : null}
          </p>

          <Button
            label="Claim username"
            type="submit"
            busy={claiming}
            disabled={!canClaim}
            fullWidth
          />

          <button
            type="button"
            onClick={signOut}
            className="mx-auto rounded-md py-1 text-footnote font-medium text-ink-400 hover:text-ink-600"
          >
            Sign out
          </button>
        </div>
      </form>
    </div>
  );
}
