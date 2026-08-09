"use client";

/**
 * Delete account.
 *
 * Two deliberately effortful steps for an irreversible action:
 *
 *   Step 1  State exactly what is destroyed and what is retained, and why.
 *   Step 2  Re-authenticate with the account password, then type DELETE.
 *
 * Re-authentication matters because a session may be days old; without it, an
 * unattended unlocked browser is enough to destroy an account. The deletion runs
 * in the `delete-account` Edge Function, which derives the target from the
 * caller's verified JWT — this client cannot name whose account to delete.
 */

import { useState } from "react";

import { Banner, Button, Dialog, TextField } from "@/components/ui";
import { deleteOwnAccount } from "@/lib/account";
import { useAuthenticatedSession } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";

/** Matched case-sensitively, so it cannot be completed by muscle memory. */
const CONFIRMATION_WORD = "DELETE";

export function DeleteAccountDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { email, signOut } = useAuthenticatedSession();

  const [step, setStep] = useState<"explain" | "confirm" | "working">("explain");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (step === "working") {
      return;
    }

    setStep("explain");
    setPassword("");
    setConfirmation("");
    setError(null);
    onClose();
  };

  const canSubmit = password.length > 0 && confirmation === CONFIRMATION_WORD;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!canSubmit || step === "working") {
      return;
    }

    if (!email) {
      setError(
        "WITHRA could not confirm your email address. Sign out, sign back in, and try again."
      );

      return;
    }

    setStep("working");
    setError(null);

    // Re-authenticate: proves recent possession of the password, and refreshes
    // the access token the Edge Function will verify.
    const { error: reauthError } = await getSupabase().auth.signInWithPassword({
      email,
      password,
    });

    if (reauthError) {
      setStep("confirm");
      setError(
        reauthError.message.toLowerCase().includes("invalid login")
          ? "That password is not correct."
          : reauthError.message
      );

      return;
    }

    const result = await deleteOwnAccount();

    if (!result.ok) {
      setStep("confirm");
      setError(result.error);
      return;
    }

    // The Auth user is gone, so the stored token is now invalid. Clear local
    // session state and return to the unauthenticated view.
    await signOut();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      blocking={step === "working"}
      title={step === "explain" ? "Delete your account?" : "Confirm deletion"}
      description={
        step === "explain"
          ? "This is permanent and cannot be undone."
          : undefined
      }
    >
      {error ? <Banner tone="error" message={error} /> : null}

      {step === "explain" ? (
        <>
          {/*
            States the outcome honestly, including what is not deleted. Claiming
            that messages in other people's conversations disappear would be
            false, so it is spelled out.
          */}
          <div className="flex flex-col gap-4 rounded-field border border-ink-150 bg-sunken p-4">
            <div>
              <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-500">
                What is deleted
              </h3>

              <p className="mt-1.5 text-footnote leading-relaxed text-ink-500">
                Your sign-in and password, your name, your username, and your
                profile photo. Your username becomes available to others.
              </p>
            </div>

            <div>
              <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-500">
                What remains
              </h3>

              <p className="mt-1.5 text-footnote leading-relaxed text-ink-500">
                Messages and files you sent in conversations with other people
                stay in their conversation history — they are part of that
                person&apos;s record too, not only yours. They are permanently
                reattributed to &ldquo;Deleted account&rdquo;, which carries none
                of your details and can never be signed in to.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Button
              label="Continue"
              variant="destructive"
              onClick={() => setStep("confirm")}
              fullWidth
            />

            <Button
              label="Cancel"
              variant="secondary"
              onClick={close}
              fullWidth
            />
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <TextField
            label="Your password"
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            hint="Confirming your password protects your account from being deleted by someone else using this browser."
            autoComplete="current-password"
            disabled={step === "working"}
            required
          />

          <TextField
            label={`Type ${CONFIRMATION_WORD} to confirm`}
            value={confirmation}
            onChange={(event) => {
              setConfirmation(event.target.value);
              setError(null);
            }}
            placeholder={CONFIRMATION_WORD}
            // The comparison is case-sensitive on purpose.
            autoCapitalize="characters"
            autoComplete="off"
            disabled={step === "working"}
            required
          />

          <div className="flex flex-col gap-2">
            <Button
              label="Delete my account"
              type="submit"
              variant="destructive"
              busy={step === "working"}
              disabled={!canSubmit}
              fullWidth
            />

            <Button
              label="Cancel"
              variant="secondary"
              onClick={close}
              disabled={step === "working"}
              fullWidth
            />
          </div>

          {step === "working" ? (
            <p aria-live="polite" className="text-center text-caption text-ink-400">
              Deleting your account…
            </p>
          ) : null}
        </form>
      )}
    </Dialog>
  );
}
