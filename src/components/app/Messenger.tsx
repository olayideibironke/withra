"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { Conversation } from "./Conversation";
import { ConversationList } from "./ConversationList";
import { HelpPanel } from "./HelpPanel";
import { NewChatDialog } from "./NewChatDialog";
import { ProfilePanel } from "./ProfilePanel";
import { SettingsPanel } from "./SettingsPanel";

import { BrandLockup, Icon } from "@/components/Brand";
import { Avatar, Banner } from "@/components/ui";
import { ensureE2EERegistration } from "@/lib/e2ee-registration";
import { useAuthenticatedSession } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";
import { useInbox } from "@/lib/useInbox";

type UtilityPanel =
  | "settings"
  | "profile"
  | "help"
  | null;

type E2EEBootstrapStatus =
  | "idle"
  | "initializing"
  | "ready"
  | "error";

export function Messenger() {
  const {
    userId,
    profile,
    profileStatus,
    profileError,
    reloadProfile,
    signOut,
  } = useAuthenticatedSession();

  const {
    entries,
    status,
    error,
    retry,
    clearUnread,
    refresh,
  } = useInbox(userId);

  const [selectedId, setSelectedId] =
    useState<string | null>(null);

  const [newChatOpen, setNewChatOpen] =
    useState(false);

  const [utilityPanel, setUtilityPanel] =
    useState<UtilityPanel>(null);

  const [inviteError, setInviteError] =
    useState<string | null>(null);

  const [inviteRetry, setInviteRetry] =
    useState(0);

  const [
    e2eeStatus,
    setE2EEStatus,
  ] = useState<E2EEBootstrapStatus>("idle");

  const [
    e2eeError,
    setE2EEError,
  ] = useState<string | null>(null);

  const [
    e2eeRetry,
    setE2EERetry,
  ] = useState(0);

  const handledInviteRef =
    useRef<string | null>(null);

  const e2eeAttemptRef =
    useRef<string | null>(null);

  const select = useCallback(
    (conversationId: string) => {
      clearUnread(conversationId);
      setSelectedId(conversationId);
      setUtilityPanel(null);
    },
    [clearUnread]
  );

  const handleRead = useCallback(
    (conversationId: string) => {
      clearUnread(conversationId);
    },
    [clearUnread]
  );

  const openUtilityPanel = (
    panel: Exclude<UtilityPanel, null>
  ) => {
    setSelectedId(null);
    setUtilityPanel(panel);
  };

  const closeUtilityPanel = () => {
    setUtilityPanel(null);
  };

  /* ==========================================================================
     E2EE bootstrap
     ========================================================================== */

  useEffect(() => {
    if (!userId) {
      return;
    }

    const attemptKey =
      `${userId}:${e2eeRetry}`;

    if (
      e2eeAttemptRef.current ===
      attemptKey
    ) {
      return;
    }

    e2eeAttemptRef.current =
      attemptKey;

    setE2EEStatus("initializing");
    setE2EEError(null);

    let cancelled = false;

    const initializeEncryption =
      async () => {
        try {
          await ensureE2EERegistration(
            userId
          );

          if (cancelled) {
            return;
          }

          setE2EEStatus("ready");
        } catch (caught) {
          if (cancelled) {
            return;
          }

          setE2EEStatus("error");

          setE2EEError(
            caught instanceof Error
              ? caught.message
              : "WITHRA could not prepare encryption on this device."
          );
        }
      };

    void initializeEncryption();

    return () => {
      cancelled = true;
    };
  }, [
    userId,
    e2eeRetry,
  ]);

  /* ==========================================================================
     Invite acceptance
     ========================================================================== */

  useEffect(() => {
    const search =
      new URLSearchParams(
        window.location.search
      );

    const inviteToken =
      search.get("invite")?.trim();

    if (!inviteToken) {
      return;
    }

    const attemptKey =
      `${inviteToken}:${inviteRetry}`;

    if (
      handledInviteRef.current ===
      attemptKey
    ) {
      return;
    }

    handledInviteRef.current =
      attemptKey;

    setInviteError(null);

    const acceptInvite =
      async () => {
        const supabase =
          getSupabase();

        const {
          data,
          error: inviteRpcError,
        } = await supabase.rpc(
          "accept_withra_invite",
          {
            invite_token:
              inviteToken,
          }
        );

        if (inviteRpcError) {
          setInviteError(
            inviteRpcError.message ||
              "WITHRA could not accept this invitation."
          );
          return;
        }

        if (
          typeof data !==
            "string" ||
          data.length === 0
        ) {
          setInviteError(
            "WITHRA accepted the invitation but could not open the conversation."
          );
          return;
        }

        select(data);

        void refresh();

        const currentUrl =
          new URL(
            window.location.href
          );

        currentUrl.searchParams.delete(
          "invite"
        );

        const cleanUrl =
          currentUrl.pathname +
          currentUrl.search +
          currentUrl.hash;

        window.history.replaceState(
          window.history.state,
          "",
          cleanUrl
        );
      };

    void acceptInvite();
  }, [
    inviteRetry,
    refresh,
    select,
  ]);

  /* ==========================================================================
     Derived state
     ========================================================================== */

  const totalUnread =
    entries.reduce(
      (sum, entry) =>
        sum +
        entry.unread_count,
      0
    );

  const detailPane =
    utilityPanel ===
    "settings" ? (
      <SettingsPanel
        onClose={
          closeUtilityPanel
        }
      />
    ) : utilityPanel ===
      "profile" ? (
      <ProfilePanel
        onClose={
          closeUtilityPanel
        }
      />
    ) : utilityPanel ===
      "help" ? (
      <HelpPanel
        onClose={
          closeUtilityPanel
        }
      />
    ) : selectedId ? (
      <Conversation
        key={selectedId}
        conversationId={
          selectedId
        }
        userId={userId}
        onBack={() =>
          setSelectedId(null)
        }
        onRead={handleRead}
      />
    ) : (
      <EmptyDetail
        onStartChat={() =>
          setNewChatOpen(true)
        }
      />
    );

  const showDetailOnNarrow =
    utilityPanel !== null ||
    selectedId !== null;

  /* ==========================================================================
     Render
     ========================================================================== */

  return (
    <div className="relative flex h-dvh min-h-0 w-full overflow-hidden bg-canvas">
      {inviteError ? (
        <div className="absolute left-1/2 top-4 z-[100] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2">
          <Banner
            tone="error"
            message={inviteError}
            action={{
              label: "Try again",
              onClick: () => {
                handledInviteRef.current =
                  null;

                setInviteError(
                  null
                );

                setInviteRetry(
                  (current) =>
                    current + 1
                );
              },
            }}
          />
        </div>
      ) : null}

      {e2eeStatus === "error" &&
      e2eeError ? (
        <div className="absolute left-1/2 top-4 z-[99] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2">
          <Banner
            tone="warning"
            message={`Encryption setup needs attention. ${e2eeError}`}
            action={{
              label: "Retry",
              onClick: () => {
                e2eeAttemptRef.current =
                  null;

                setE2EEError(
                  null
                );

                setE2EERetry(
                  (current) =>
                    current + 1
                );
              },
            }}
          />
        </div>
      ) : null}

      <aside
        aria-label="Conversations"
        className={`min-h-0 flex-col border-r border-ink-150 bg-surface ${
          showDetailOnNarrow
            ? "hidden lg:flex"
            : "flex"
        } w-full lg:w-[22rem] lg:flex-none xl:w-[23.5rem]`}
      >
        <header className="shrink-0 border-b border-ink-100 bg-surface">
          <div className="flex min-h-[5rem] items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <BrandLockup />

              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-300">
                  Private beta
                </span>

                {totalUnread >
                0 ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-1 w-1 rounded-full bg-ink-200"
                    />

                    <span className="text-caption font-semibold text-withra-600">
                      {totalUnread} unread
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setNewChatOpen(
                  true
                )
              }
              aria-label="New conversation"
              title="New conversation"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ink-150 bg-surface text-ink-700 transition hover:border-withra-200 hover:bg-withra-50 hover:text-withra-700"
            >
              <Icon
                name="compose"
                size={17}
              />
            </button>
          </div>
        </header>

        {profileStatus ===
          "error" &&
        profileError ? (
          <div className="shrink-0 px-4 pt-3">
            <Banner
              tone="warning"
              message={`Your profile could not be loaded. ${profileError}`}
              action={{
                label: "Retry",
                onClick:
                  reloadProfile,
              }}
            />
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-hidden">
          <ConversationList
            entries={entries}
            status={status}
            error={error}
            currentUserId={
              userId
            }
            selectedId={
              selectedId
            }
            onSelect={select}
            onRetry={retry}
            onStartChat={() =>
              setNewChatOpen(
                true
              )
            }
          />
        </div>

        <nav
          aria-label="Account and support"
          className="shrink-0 border-t border-ink-100 bg-surface px-3 pb-3 pt-3"
        >
          <div className="flex flex-col gap-1">
            <UtilityButton
              label="Settings"
              active={
                utilityPanel ===
                "settings"
              }
              onClick={() =>
                openUtilityPanel(
                  "settings"
                )
              }
              icon={
                <SettingsIcon />
              }
            />

            <UtilityButton
              label="Profile"
              subtitle={
                profile?.username
                  ? `@${profile.username}`
                  : undefined
              }
              active={
                utilityPanel ===
                "profile"
              }
              onClick={() =>
                openUtilityPanel(
                  "profile"
                )
              }
              icon={
                <Avatar
                  size="sm"
                  uri={
                    profile?.avatar_url
                  }
                  displayName={
                    profile?.display_name
                  }
                  username={
                    profile?.username
                  }
                  seed={userId}
                />
              }
            />

            <UtilityButton
              label="Help"
              active={
                utilityPanel ===
                "help"
              }
              onClick={() =>
                openUtilityPanel(
                  "help"
                )
              }
              icon={
                <HelpIcon />
              }
            />
          </div>

          <div className="my-2 border-t border-ink-100" />

          <button
            type="button"
            onClick={() =>
              void signOut()
            }
            className="group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left transition hover:bg-ink-50"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center text-ink-400 transition group-hover:text-ink-700">
              <SignOutIcon />
            </span>

            <span className="text-footnote font-medium text-ink-600 transition group-hover:text-ink-900">
              Sign out
            </span>
          </button>

          <div className="mt-2 border-t border-ink-100 pt-3">
            <p className="text-center text-[0.625rem] leading-relaxed tracking-[0.02em] text-ink-300">
              A product of
              <br />
              <span className="font-medium text-ink-400">
                Westforge Holdings Inc.
              </span>
            </p>
          </div>
        </nav>
      </aside>

      <main
        className={`min-h-0 min-w-0 flex-1 overflow-hidden ${
          showDetailOnNarrow
            ? "flex flex-col"
            : "hidden lg:flex lg:flex-col"
        }`}
      >
        {detailPane}
      </main>

      <NewChatDialog
        open={newChatOpen}
        onClose={() =>
          setNewChatOpen(false)
        }
        currentUserId={userId}
        onOpened={(
          conversationId
        ) => {
          setNewChatOpen(
            false
          );

          select(
            conversationId
          );

          void refresh();
        }}
      />
    </div>
  );
}

function UtilityButton({
  label,
  subtitle,
  active,
  onClick,
  icon,
}: {
  label: string;
  subtitle?: string;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={
        active
          ? "page"
          : undefined
      }
      className={`group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left transition ${
        active
          ? "bg-withra-50 text-withra-700"
          : "text-ink-600 hover:bg-ink-50 hover:text-ink-900"
      }`}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center">
        {icon}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block text-footnote font-medium">
          {label}
        </span>

        {subtitle ? (
          <span className="block truncate text-micro text-ink-400">
            {subtitle}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function SettingsIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="3"
      />

      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-2.12 2.12-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V20.2h-3v-.08a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06-2.12-2.12.06-.06A1.65 1.65 0 0 0 7.2 15a1.65 1.65 0 0 0-1.51-1H5.6v-3h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06L8.93 6l.06.06a1.65 1.65 0 0 0 1.82.33 1.65 1.65 0 0 0 1-1.51V4.8h3v.08a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06 2.12 2.12-.06.06a1.65 1.65 0 0 0-.33 1.82 1.65 1.65 0 0 0 1.51 1h.09v3h-.09a1.65 1.65 0 0 0-1.53 1z" />
    </svg>
  );
}

function HelpIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
      />

      <path d="M9.7 9a2.45 2.45 0 0 1 4.7 1c0 1.8-2.4 2.1-2.4 3.8" />

      <path d="M12 17.4h.01" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10" />

      <path d="M14 8l4 4-4 4" />

      <path d="M18 12H9" />
    </svg>
  );
}

function EmptyDetail({
  onStartChat,
}: {
  onStartChat: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-1 items-center justify-center overflow-hidden px-8">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-[1.25rem] bg-withra-100 text-withra-700">
          <Icon
            name="compose"
            size={22}
          />
        </div>

        <span className="mb-3 text-micro font-semibold uppercase tracking-[0.18em] text-withra-600">
          WITHRA
        </span>

        <h2 className="text-2xl font-semibold tracking-[-0.035em] text-ink-900">
          A conversation starts with someone.
        </h2>

        <p className="mt-3 max-w-sm text-callout leading-6 text-ink-500">
          Choose someone from your conversations, or find a person by the
          username they chose.
        </p>

        <button
          type="button"
          onClick={onStartChat}
          className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-full bg-withra-500 px-5 text-callout font-semibold text-white transition hover:bg-withra-600"
        >
          <Icon
            name="plus"
            size={16}
          />

          Start a conversation
        </button>

        <p className="mt-5 text-caption text-ink-300">
          No phone number or contact upload required.
        </p>
      </div>
    </div>
  );
}