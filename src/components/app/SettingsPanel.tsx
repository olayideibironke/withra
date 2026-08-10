"use client";

/**
 * WITHRA settings.
 *
 * Capabilities:
 * - identity
 * - profile photo
 * - case-insensitive username availability
 * - personal invite link
 * - account access
 * - secure access for another device
 * - privacy information
 * - account deletion
 */

import {
  useRef,
  useState,
} from "react";

import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { ShareInviteCard } from "./ShareInviteCard";

import {
  Avatar,
  Banner,
  Button,
  IconButton,
  Spinner,
  TextField,
} from "@/components/ui";

import {
  provisionE2EERecovery,
} from "@/lib/e2ee-recovery";

import { resolveDisplayName } from "@/lib/format";

import {
  AVATAR_LIMIT_LABEL,
  AVATAR_MAX_BYTES,
  IMAGE_ACCEPT,
} from "@/lib/media";

import {
  useAuthenticatedSession,
} from "@/lib/session";

import {
  removeAvatarObject,
  uploadAvatar,
} from "@/lib/storage";

import {
  getSupabase,
} from "@/lib/supabase";

import type {
  Profile,
} from "@/lib/types";

import {
  USERNAME_HINT,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  isUsernameTakenError,
  sanitiseUsernameInput,
  validateUsername,
} from "@/lib/username";

const PROFILE_COLUMNS =
  "id, username, display_name, avatar_url, deleted_at";

type UsernameAvailability =
  | "idle"
  | "current"
  | "checking"
  | "available"
  | "taken"
  | "unknown";

export function SettingsPanel({
  onClose,
}: {
  onClose: () => void;
}) {
  const {
    userId,
    email,
    profile,
    applyProfile,
    signOut,
  } = useAuthenticatedSession();

  const fileRef =
    useRef<HTMLInputElement>(
      null
    );

  const usernameCheckRef =
    useRef(0);

  const usernameTimerRef =
    useRef<
      ReturnType<
        typeof setTimeout
      > | null
    >(null);

  const originalUsername =
    profile?.username ?? "";

  const [
    displayName,
    setDisplayName,
  ] =
    useState(
      profile?.display_name ??
        ""
    );

  const [
    username,
    setUsername,
  ] =
    useState(
      originalUsername
    );

  const [
    usernameAvailability,
    setUsernameAvailability,
  ] =
    useState<UsernameAvailability>(
      originalUsername
        ? "current"
        : "idle"
    );

  const [
    saving,
    setSaving,
  ] =
    useState(false);

  const [
    photoBusy,
    setPhotoBusy,
  ] =
    useState(false);

  const [
    secureAccessBusy,
    setSecureAccessBusy,
  ] =
    useState(false);

  const [
    deleteOpen,
    setDeleteOpen,
  ] =
    useState(false);

  const [
    notice,
    setNotice,
  ] =
    useState<
      string | null
    >(null);

  const [
    formError,
    setFormError,
  ] =
    useState<
      string | null
    >(null);

  const [
    nameError,
    setNameError,
  ] =
    useState<
      string | null
    >(null);

  const [
    usernameError,
    setUsernameError,
  ] =
    useState<
      string | null
    >(null);

  const changed =
    displayName.trim() !==
      (
        profile
          ?.display_name ??
        ""
      ).trim() ||
    username !==
      originalUsername;

  const usernameChanged =
    username !==
    originalUsername;

  /* ------------------------------------------------------------------------
     Username availability
     ------------------------------------------------------------------------ */

  const handleUsernameChange = (
    raw: string
  ) => {
    const next =
      sanitiseUsernameInput(
        raw
      );

    setUsername(
      next
    );

    setUsernameError(
      null
    );

    setNotice(
      null
    );

    setFormError(
      null
    );

    if (
      usernameTimerRef.current
    ) {
      clearTimeout(
        usernameTimerRef.current
      );
    }

    const checkId =
      usernameCheckRef.current +
      1;

    usernameCheckRef.current =
      checkId;

    if (
      next ===
      originalUsername
    ) {
      setUsernameAvailability(
        "current"
      );

      return;
    }

    if (
      next.length <
        USERNAME_MIN_LENGTH ||
      validateUsername(
        next
      )
    ) {
      setUsernameAvailability(
        "idle"
      );

      return;
    }

    setUsernameAvailability(
      "checking"
    );

    usernameTimerRef.current =
      setTimeout(
        async () => {
          const {
            data,
            error,
          } =
            await getSupabase().rpc(
              "is_username_available",
              {
                requested_username:
                  next,
              }
            );

          if (
            usernameCheckRef.current !==
            checkId
          ) {
            return;
          }

          if (error) {
            setUsernameAvailability(
              "unknown"
            );

            return;
          }

          setUsernameAvailability(
            data === true
              ? "available"
              : "taken"
          );
        },
        400
      );
  };

  /* ------------------------------------------------------------------------
     Save profile
     ------------------------------------------------------------------------ */

  const save = async (
    event:
      React.FormEvent
  ) => {
    event.preventDefault();

    if (saving) {
      return;
    }

    const cleanName =
      displayName.trim();

    setFormError(
      null
    );

    setNotice(
      null
    );

    setNameError(
      null
    );

    setUsernameError(
      null
    );

    let invalid =
      false;

    if (!cleanName) {
      setNameError(
        "Enter the name you want people to see."
      );

      invalid =
        true;
    } else if (
      cleanName.length >
      50
    ) {
      setNameError(
        "Names can be up to 50 characters."
      );

      invalid =
        true;
    }

    const usernameProblem =
      validateUsername(
        username
      );

    if (
      usernameProblem
    ) {
      setUsernameError(
        usernameProblem
      );

      invalid =
        true;
    }

    if (
      usernameChanged &&
      usernameAvailability ===
        "taken"
    ) {
      setUsernameError(
        `@${username} is already taken. Choose another username.`
      );

      invalid =
        true;
    }

    if (
      usernameChanged &&
      usernameAvailability ===
        "checking"
    ) {
      setUsernameError(
        "Wait a moment while WITHRA checks that username."
      );

      invalid =
        true;
    }

    if (invalid) {
      return;
    }

    setSaving(
      true
    );

    if (
      usernameChanged
    ) {
      const {
        data:
          available,
        error:
          availabilityError,
      } =
        await getSupabase().rpc(
          "is_username_available",
          {
            requested_username:
              username,
          }
        );

      if (
        !availabilityError &&
        available ===
          false
      ) {
        setSaving(
          false
        );

        setUsernameAvailability(
          "taken"
        );

        setUsernameError(
          `@${username} is already taken. Choose another username.`
        );

        return;
      }
    }

    const {
      data,
      error,
    } =
      await getSupabase()
        .from(
          "profiles"
        )
        .update({
          display_name:
            cleanName,

          username,
        })
        .eq(
          "id",
          userId
        )
        .select(
          PROFILE_COLUMNS
        )
        .single<Profile>();

    setSaving(
      false
    );

    if (error) {
      if (
        isUsernameTakenError(
          error
        )
      ) {
        setUsernameAvailability(
          "taken"
        );

        setUsernameError(
          `@${username} was just taken. Choose another username.`
        );

        return;
      }

      setFormError(
        error.message
      );

      return;
    }

    applyProfile(
      data
    );

    setUsernameAvailability(
      "current"
    );

    setNotice(
      "Your profile is updated."
    );
  };

  /* ------------------------------------------------------------------------
     Profile photo
     ------------------------------------------------------------------------ */

  const changePhoto =
    async (
      file:
        File |
        undefined
    ) => {
      if (!file) {
        return;
      }

      setFormError(
        null
      );

      setNotice(
        null
      );

      if (
        !file.type.startsWith(
          "image/"
        )
      ) {
        setFormError(
          "Choose an image file."
        );

        return;
      }

      if (
        file.size >
        AVATAR_MAX_BYTES *
          12
      ) {
        setFormError(
          "That image is too large to process. Try a smaller one."
        );

        return;
      }

      setPhotoBusy(
        true
      );

      const previousUrl =
        profile?.avatar_url ??
        null;

      try {
        const {
          publicUrl,
        } =
          await uploadAvatar(
            userId,
            file
          );

        const {
          data,
          error,
        } =
          await getSupabase()
            .from(
              "profiles"
            )
            .update({
              avatar_url:
                publicUrl,
            })
            .eq(
              "id",
              userId
            )
            .select(
              PROFILE_COLUMNS
            )
            .single<Profile>();

        if (error) {
          throw new Error(
            error.message
          );
        }

        applyProfile(
          data
        );

        setNotice(
          "Your profile photo is updated."
        );

        if (
          previousUrl
        ) {
          void removeAvatarObject(
            previousUrl
          ).catch(
            () =>
              undefined
          );
        }
      } catch (
        caught
      ) {
        setFormError(
          caught instanceof
            Error
            ? caught.message
            : "That photo could not be uploaded."
        );
      } finally {
        setPhotoBusy(
          false
        );
      }
    };

  const removePhoto =
    async () => {
      setFormError(
        null
      );

      setNotice(
        null
      );

      setPhotoBusy(
        true
      );

      const previousUrl =
        profile?.avatar_url ??
        null;

      const {
        data,
        error,
      } =
        await getSupabase()
          .from(
            "profiles"
          )
          .update({
            avatar_url:
              null,
          })
          .eq(
            "id",
            userId
          )
          .select(
            PROFILE_COLUMNS
          )
          .single<Profile>();

      setPhotoBusy(
        false
      );

      if (error) {
        setFormError(
          error.message
        );

        return;
      }

      applyProfile(
        data
      );

      if (
        previousUrl
      ) {
        void removeAvatarObject(
          previousUrl
        ).catch(
          () =>
            undefined
        );
      }

      setNotice(
        "Your profile photo is removed."
      );
    };

  /* ------------------------------------------------------------------------
     Secure access for another device
     ------------------------------------------------------------------------ */

  const secureOtherDevices =
    async () => {
      if (
        secureAccessBusy
      ) {
        return;
      }

      setFormError(
        null
      );

      setNotice(
        null
      );

      setSecureAccessBusy(
        true
      );

      try {
        const result =
          await provisionE2EERecovery({
            userId,
            mode:
              "interactive",
          });

        if (
          result.status !==
          "ready"
        ) {
          setFormError(
            "Secure access was not completed. Try again from a browser where your secure conversations already work."
          );

          return;
        }

        setNotice(
          "Secure access for your other devices is ready."
        );
      } catch {
        setFormError(
          "WITHRA could not prepare secure access for another device. Try again from a browser where your secure conversations already work."
        );
      } finally {
        setSecureAccessBusy(
          false
        );
      }
    };

  const name =
    resolveDisplayName(
      profile?.display_name ??
        null,
      profile?.username ??
        null
    );

  const usernameRuleError =
    username.length > 0
      ? validateUsername(
          username
        )
      : null;

  /* ------------------------------------------------------------------------
     Render
     ------------------------------------------------------------------------ */

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center gap-2 border-b border-ink-150 bg-surface px-3 py-2.5">
        <IconButton
          name="arrow-left"
          label="Back to conversations"
          onClick={
            onClose
          }
        />

        <h2 className="text-[0.9375rem] font-semibold text-ink-900">
          Settings
        </h2>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-slim px-5 py-6">
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          {formError ? (
            <Banner
              tone="error"
              message={
                formError
              }
            />
          ) : null}

          {notice ? (
            <Banner
              tone="success"
              message={
                notice
              }
            />
          ) : null}

          {/* IDENTITY */}

          <section className="flex flex-col items-center gap-3 rounded-card border border-ink-150 bg-surface p-6">
            <Avatar
              size="xl"
              uri={
                profile
                  ?.avatar_url
              }
              displayName={
                profile
                  ?.display_name
              }
              username={
                profile
                  ?.username
              }
              seed={
                userId
              }
            />

            <div className="text-center">
              <p className="text-[1.0625rem] font-semibold text-ink-900">
                {name}
              </p>

              {profile?.username ? (
                <p className="text-footnote text-ink-400">
                  @
                  {
                    profile.username
                  }
                </p>
              ) : null}
            </div>

            <input
              ref={
                fileRef
              }
              type="file"
              accept={
                IMAGE_ACCEPT
              }
              onChange={(
                event
              ) => {
                void changePhoto(
                  event
                    .target
                    .files?.[0]
                );

                event.target.value =
                  "";
              }}
              className="hidden"
              aria-hidden="true"
              tabIndex={
                -1
              }
            />

            <div className="flex gap-2">
              <Button
                label={
                  profile?.avatar_url
                    ? "Change photo"
                    : "Add photo"
                }
                variant="secondary"
                icon="image"
                busy={
                  photoBusy
                }
                onClick={() =>
                  fileRef.current?.click()
                }
              />

              {profile?.avatar_url ? (
                <Button
                  label="Remove"
                  variant="ghost"
                  icon="trash"
                  disabled={
                    photoBusy
                  }
                  onClick={() =>
                    void removePhoto()
                  }
                />
              ) : null}
            </div>

            <p className="text-center text-caption text-ink-400">
              JPEG, PNG or
              WebP, up to{" "}
              {
                AVATAR_LIMIT_LABEL
              }
              . Photos are
              resized in your
              browser before
              upload.
            </p>
          </section>

          {/* PROFILE */}

          <form
            onSubmit={
              save
            }
            className="flex flex-col gap-4"
            noValidate
          >
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Profile
            </h3>

            <TextField
              label="Name"
              value={
                displayName
              }
              onChange={(
                event
              ) => {
                setDisplayName(
                  event.target
                    .value
                );

                setNameError(
                  null
                );

                setNotice(
                  null
                );
              }}
              error={
                nameError
              }
              hint="The name people see in conversations."
              maxLength={
                50
              }
              required
            />

            <TextField
              label="Username"
              value={
                username
              }
              onChange={(
                event
              ) =>
                handleUsernameChange(
                  event.target
                    .value
                )
              }
              error={
                usernameError ??
                usernameRuleError
              }
              hint={
                USERNAME_HINT
              }
              prefix="@"
              autoCapitalize="none"
              autoComplete="off"
              maxLength={
                USERNAME_MAX_LENGTH
              }
              required
              trailing={
                usernameAvailability ===
                "checking" ? (
                  <Spinner />
                ) : null
              }
            />

            <div
              aria-live="polite"
              className="min-h-4 -mt-2 text-caption"
            >
              {usernameAvailability ===
              "current" ? (
                <span className="text-ink-400">
                  This is your
                  current
                  username.
                </span>
              ) : usernameAvailability ===
                "available" ? (
                <span className="font-medium text-success-500">
                  @{username} is
                  available.
                </span>
              ) : usernameAvailability ===
                "taken" ? (
                <span className="font-medium text-danger-600">
                  @{username} is
                  already taken.
                </span>
              ) : usernameAvailability ===
                "unknown" ? (
                <span className="text-ink-400">
                  WITHRA could
                  not check that
                  username yet.
                </span>
              ) : null}
            </div>

            <Button
              label="Save changes"
              type="submit"
              busy={
                saving
              }
              disabled={
                !changed ||
                usernameAvailability ===
                  "checking" ||
                usernameAvailability ===
                  "taken"
              }
              fullWidth
            />
          </form>

          {/* INVITE */}

          <section className="flex flex-col gap-3">
            <div>
              <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
                Invite
              </h3>

              <p className="mt-1 text-caption leading-relaxed text-ink-400">
                Bring someone
                directly into a
                conversation
                with you.
              </p>
            </div>

            <ShareInviteCard />
          </section>

          {/* ACCOUNT */}

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Account
            </h3>

            <div className="rounded-card border border-ink-150 bg-surface">
              <div className="border-b border-ink-100 px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">
                  Email
                </p>

                <p className="text-caption text-ink-400">
                  {email ??
                    "Not available"}
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  void signOut()
                }
                className="w-full px-4 py-3 text-left transition-colors hover:bg-ink-50"
              >
                <span className="block text-footnote font-medium text-ink-900">
                  Sign out
                </span>

                <span className="block text-caption text-ink-400">
                  You will need
                  your email and
                  password to
                  sign back in.
                </span>
              </button>
            </div>
          </section>

          {/* DEVICES */}

          <section className="flex flex-col gap-3">
            <div>
              <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
                Devices
              </h3>

              <p className="mt-1 text-caption leading-relaxed text-ink-400">
                Prepare your
                secure account
                for use on your
                phone or another
                browser.
              </p>
            </div>

            <div className="rounded-card border border-ink-150 bg-surface p-4">
              <p className="text-footnote font-medium text-ink-900">
                Use WITHRA on
                another device
              </p>

              <p className="mt-1 text-caption leading-relaxed text-ink-500">
                Do this once
                from a browser
                where your
                secure
                conversations
                already work.
              </p>

              <div className="mt-4">
                <Button
                  label="Secure other devices"
                  variant="secondary"
                  busy={
                    secureAccessBusy
                  }
                  disabled={
                    secureAccessBusy
                  }
                  onClick={() =>
                    void secureOtherDevices()
                  }
                  fullWidth
                />
              </div>
            </div>
          </section>

          {/* PRIVACY */}

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Privacy
            </h3>

            <div className="rounded-card border border-ink-150 bg-surface">
              <div className="border-b border-ink-100 px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">
                  Who can read
                  your
                  conversations
                </p>

                <p className="mt-1 text-caption leading-relaxed text-ink-500">
                  Secure text
                  conversations
                  use
                  end-to-end
                  encryption.
                  Access to the
                  rest of your
                  WITHRA account
                  is protected
                  by account and
                  database
                  controls.
                </p>
              </div>

              <div className="px-4 py-3">
                <p className="text-footnote font-medium text-ink-900">
                  AI
                </p>

                <p className="mt-1 text-caption leading-relaxed text-ink-500">
                  WITHRA AI does
                  not silently
                  read your
                  conversations.
                  Conversation
                  context is
                  shared only
                  when you
                  explicitly
                  choose it for
                  an AI request.
                </p>
              </div>
            </div>

            <p className="px-1 text-caption leading-relaxed text-ink-400">
              WITHRA protects
              supported secure
              text
              conversations
              with end-to-end
              encryption.
            </p>
          </section>

          {/* DANGER ZONE */}

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Danger zone
            </h3>

            <button
              type="button"
              onClick={() =>
                setDeleteOpen(
                  true
                )
              }
              className="rounded-card border border-danger-100 bg-surface px-4 py-3 text-left transition-colors hover:bg-danger-50"
            >
              <span className="block text-footnote font-medium text-danger-600">
                Delete account
              </span>

              <span className="block text-caption text-ink-400">
                Permanent. This
                cannot be
                undone.
              </span>
            </button>
          </section>

          <p className="pb-4 text-center text-caption text-ink-300">
            withra.us
          </p>
        </div>
      </div>

      <DeleteAccountDialog
        open={
          deleteOpen
        }
        onClose={() =>
          setDeleteOpen(
            false
          )
        }
      />
    </div>
  );
}