"use client";

/**
 * Settings: profile photo, name, username, account, privacy, deletion.
 *
 * Deliberately short. Every control here does something real — no placeholder
 * preferences, and no security toggles that do not map to an implemented
 * mechanism.
 */

import { useRef, useState } from "react";

import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { Avatar, Banner, Button, IconButton, TextField } from "@/components/ui";
import { AVATAR_LIMIT_LABEL, IMAGE_ACCEPT, AVATAR_MAX_BYTES } from "@/lib/media";
import { resolveDisplayName } from "@/lib/format";
import { useAuthenticatedSession } from "@/lib/session";
import { removeAvatarObject, uploadAvatar } from "@/lib/storage";
import { getSupabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";
import {
  USERNAME_HINT,
  USERNAME_MAX_LENGTH,
  isUsernameTakenError,
  sanitiseUsernameInput,
  validateUsername,
} from "@/lib/username";

const PROFILE_COLUMNS = "id, username, display_name, avatar_url, deleted_at";

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { userId, email, profile, applyProfile, signOut } =
    useAuthenticatedSession();

  const fileRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(profile?.display_name ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");

  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);

  const changed =
    displayName.trim() !== (profile?.display_name ?? "").trim() ||
    username !== (profile?.username ?? "");

  const save = async (event: React.FormEvent) => {
    event.preventDefault();

    if (saving) {
      return;
    }

    const cleanName = displayName.trim();

    setFormError(null);
    setNotice(null);
    setNameError(null);
    setUsernameError(null);

    let invalid = false;

    if (!cleanName) {
      setNameError("Enter the name you want people to see.");
      invalid = true;
    } else if (cleanName.length > 50) {
      setNameError("Names can be up to 50 characters.");
      invalid = true;
    }

    const usernameProblem = validateUsername(username);

    if (usernameProblem) {
      setUsernameError(usernameProblem);
      invalid = true;
    }

    if (invalid) {
      return;
    }

    setSaving(true);

    const { data, error } = await getSupabase()
      .from("profiles")
      .update({ display_name: cleanName, username })
      .eq("id", userId)
      .select(PROFILE_COLUMNS)
      .single<Profile>();

    setSaving(false);

    if (error) {
      if (isUsernameTakenError(error)) {
        setUsernameError(`@${username} is already taken.`);
        return;
      }

      setFormError(error.message);
      return;
    }

    applyProfile(data);
    setNotice("Your profile is updated.");
  };

  /**
   * Uploads a new photo, then points the profile at it, then removes the old
   * object. That order means a failure at any step leaves a working photo rather
   * than none.
   */
  const changePhoto = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setFormError(null);
    setNotice(null);

    if (!file.type.startsWith("image/")) {
      setFormError("Choose an image file.");
      return;
    }

    // Checked before the canvas downscale, which is what actually brings the file
    // under the bucket limit — this rejects only absurdly large originals early.
    if (file.size > AVATAR_MAX_BYTES * 12) {
      setFormError("That image is too large to process. Try a smaller one.");
      return;
    }

    setPhotoBusy(true);

    const previousUrl = profile?.avatar_url ?? null;

    try {
      const { publicUrl } = await uploadAvatar(userId, file);

      const { data, error } = await getSupabase()
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", userId)
        .select(PROFILE_COLUMNS)
        .single<Profile>();

      if (error) {
        throw new Error(error.message);
      }

      applyProfile(data);
      setNotice("Your profile photo is updated.");

      // Now unreferenced. Cleanup is best-effort: an orphaned file is a storage
      // cost, not a user-visible failure.
      if (previousUrl) {
        void removeAvatarObject(previousUrl).catch(() => undefined);
      }
    } catch (caught) {
      setFormError(
        caught instanceof Error
          ? caught.message
          : "That photo could not be uploaded."
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    setFormError(null);
    setNotice(null);
    setPhotoBusy(true);

    const previousUrl = profile?.avatar_url ?? null;

    const { data, error } = await getSupabase()
      .from("profiles")
      .update({ avatar_url: null })
      .eq("id", userId)
      .select(PROFILE_COLUMNS)
      .single<Profile>();

    setPhotoBusy(false);

    if (error) {
      setFormError(error.message);
      return;
    }

    applyProfile(data);

    if (previousUrl) {
      void removeAvatarObject(previousUrl).catch(() => undefined);
    }

    setNotice("Your profile photo is removed.");
  };

  const name = resolveDisplayName(
    profile?.display_name ?? null,
    profile?.username ?? null
  );

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center gap-2 border-b border-ink-150 bg-surface px-3 py-2.5">
        <IconButton
          name="arrow-left"
          label="Back to conversations"
          onClick={onClose}
        />

        <h2 className="text-[0.9375rem] font-semibold text-ink-900">Settings</h2>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-slim px-5 py-6">
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          {formError ? <Banner tone="error" message={formError} /> : null}
          {notice ? <Banner tone="success" message={notice} /> : null}

          {/* Identity + photo */}
          <section className="flex flex-col items-center gap-3 rounded-card border border-ink-150 bg-surface p-6">
            <Avatar
              size="xl"
              uri={profile?.avatar_url}
              displayName={profile?.display_name}
              username={profile?.username}
              seed={userId}
            />

            <div className="text-center">
              <p className="text-[1.0625rem] font-semibold text-ink-900">
                {name}
              </p>

              {profile?.username ? (
                <p className="text-footnote text-ink-400">
                  @{profile.username}
                </p>
              ) : null}
            </div>

            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_ACCEPT}
              onChange={(event) => {
                void changePhoto(event.target.files?.[0]);
                event.target.value = "";
              }}
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
            />

            <div className="flex gap-2">
              <Button
                label={profile?.avatar_url ? "Change photo" : "Add photo"}
                variant="secondary"
                icon="image"
                busy={photoBusy}
                onClick={() => fileRef.current?.click()}
              />

              {profile?.avatar_url ? (
                <Button
                  label="Remove"
                  variant="ghost"
                  icon="trash"
                  disabled={photoBusy}
                  onClick={() => void removePhoto()}
                />
              ) : null}
            </div>

            <p className="text-center text-caption text-ink-400">
              JPEG, PNG or WebP, up to {AVATAR_LIMIT_LABEL}. Photos are resized in
              your browser before upload.
            </p>
          </section>

          {/* Profile form */}
          <form onSubmit={save} className="flex flex-col gap-4" noValidate>
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Profile
            </h3>

            <TextField
              label="Name"
              value={displayName}
              onChange={(event) => {
                setDisplayName(event.target.value);
                setNameError(null);
                setNotice(null);
              }}
              error={nameError}
              hint="The name people see in conversations."
              maxLength={50}
              required
            />

            <TextField
              label="Username"
              value={username}
              onChange={(event) => {
                setUsername(sanitiseUsernameInput(event.target.value));
                setUsernameError(null);
                setNotice(null);
              }}
              error={usernameError}
              hint={USERNAME_HINT}
              prefix="@"
              autoCapitalize="none"
              autoComplete="off"
              maxLength={USERNAME_MAX_LENGTH}
              required
            />

            <Button
              label="Save changes"
              type="submit"
              busy={saving}
              disabled={!changed}
              fullWidth
            />
          </form>

          {/* Account */}
          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Account
            </h3>

            <div className="rounded-card border border-ink-150 bg-surface">
              <div className="border-b border-ink-100 px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">Email</p>
                <p className="text-caption text-ink-400">
                  {email ?? "Not available"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void signOut()}
                className="w-full px-4 py-3 text-left transition-colors hover:bg-ink-50"
              >
                <span className="block text-footnote font-medium text-ink-900">
                  Sign out
                </span>
                <span className="block text-caption text-ink-400">
                  You will need your email and password to sign back in.
                </span>
              </button>
            </div>
          </section>

          {/*
            Privacy copy describes only what is implemented. Conversations are
            protected by database row-level security and membership checks, which
            is real and meaningful — but it is not end-to-end encryption, and the
            product does not claim it is.
          */}
          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Privacy
            </h3>

            <div className="rounded-card border border-ink-150 bg-surface">
              <div className="border-b border-ink-100 px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">
                  Who can read your conversations
                </p>
                <p className="mt-1 text-caption leading-relaxed text-ink-500">
                  Only the people in a conversation can read its messages and open
                  its files. Access is enforced by the database on every request.
                </p>
              </div>

              <div className="px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">AI</p>
                <p className="mt-1 text-caption leading-relaxed text-ink-500">
                  No AI reads or joins your conversations. If that ever becomes
                  available, it will be something you turn on deliberately, per
                  conversation.
                </p>
              </div>
            </div>

            <p className="px-1 text-caption leading-relaxed text-ink-400">
              WITHRA does not use end-to-end encryption. We describe what the
              product actually does, and will say so plainly if that changes.
            </p>
          </section>

          {/* Deletion */}
          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Danger zone
            </h3>

            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="rounded-card border border-danger-100 bg-surface px-4 py-3 text-left transition-colors hover:bg-danger-50"
            >
              <span className="block text-footnote font-medium text-danger-600">
                Delete account
              </span>
              <span className="block text-caption text-ink-400">
                Permanent. This cannot be undone.
              </span>
            </button>
          </section>

          <p className="pb-4 text-center text-caption text-ink-300">withra.us</p>
        </div>
      </div>

      <DeleteAccountDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
