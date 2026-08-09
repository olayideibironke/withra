"use client";

/**
 * WITHRA messenger shell.
 *
 * Wide screens:
 * - fixed conversation rail
 * - flexible conversation/detail pane
 *
 * Narrow screens:
 * - conversations become the screen
 * - opening a conversation replaces the list
 *
 * Personal invite flow:
 *
 *   /invite/<token>
 *       ↓
 *   /app?invite=<token>
 *       ↓
 *   authentication / username onboarding if required
 *       ↓
 *   accept_withra_invite()
 *       ↓
 *   inviter conversation opens automatically
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { Conversation } from "./Conversation";
import { ConversationList } from "./ConversationList";
import { NewChatDialog } from "./NewChatDialog";
import { SettingsPanel } from "./SettingsPanel";

import { BrandLockup, Icon } from "@/components/Brand";
import { Avatar, Banner } from "@/components/ui";
import { useAuthenticatedSession } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";
import { useInbox } from "@/lib/useInbox";

export function Messenger() {
  const {
    userId,
    profile,
    profileStatus,
    profileError,
    reloadProfile,
  } = useAuthenticatedSession();

  const {
    entries,
    status,
    error,
    retry,
    clearUnread,
    refresh,
  } = useInbox(userId);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteRetry, setInviteRetry] = useState(0);

  /**
   * Prevent the same invite from being accepted repeatedly because of normal
   * React re-renders.
   */
  const handledInviteRef = useRef<string | null>(null);

  const select = useCallback(
    (conversationId: string) => {
      clearUnread(conversationId);
      setSelectedId(conversationId);
      setSettingsOpen(false);
    },
    [clearUnread]
  );

  const handleRead = useCallback(
    (conversationId: string) => {
      clearUnread(conversationId);
    },
    [clearUnread]
  );

  /**
   * Consume an invite only after Messenger has mounted.
   *
   * Messenger cannot mount until the visitor:
   * - is authenticated
   * - has completed username onboarding
   *
   * That means the invite token can safely remain in the URL while the new
   * user completes signup. As soon as they become a complete WITHRA user,
   * this effect accepts the invite and opens the resulting conversation.
   */
  useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const inviteToken = search.get("invite")?.trim();

    if (!inviteToken) {
      return;
    }

    const attemptKey = `${inviteToken}:${inviteRetry}`;

    if (handledInviteRef.current === attemptKey) {
      return;
    }

    handledInviteRef.current = attemptKey;
    setInviteError(null);

    const acceptInvite = async () => {
      const supabase = getSupabase();

      const { data, error: inviteRpcError } = await supabase.rpc(
        "accept_withra_invite",
        {
          invite_token: inviteToken,
        }
      );

      if (inviteRpcError) {
        setInviteError(
          inviteRpcError.message ||
            "WITHRA could not accept this invitation."
        );
        return;
      }

      if (typeof data !== "string" || data.length === 0) {
        setInviteError(
          "WITHRA accepted the invitation but could not open the conversation."
        );
        return;
      }

      /**
       * Open the inviter's conversation immediately.
       */
      select(data);

      /**
       * The conversation may have been created by accepting this invite, so
       * refresh the inbox to make the new person appear in the left rail.
       */
      void refresh();

      /**
       * Consume the invite from the browser URL after success.
       *
       * This prevents reloads from repeatedly accepting the same invite while
       * leaving the user on the normal /app address.
       */
      const currentUrl = new URL(window.location.href);

      currentUrl.searchParams.delete("invite");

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
  }, [inviteRetry, refresh, select]);

  const totalUnread = entries.reduce(
    (sum, entry) => sum + entry.unread_count,
    0
  );

  const detailPane = settingsOpen ? (
    <SettingsPanel onClose={() => setSettingsOpen(false)} />
  ) : selectedId ? (
    <Conversation
      key={selectedId}
      conversationId={selectedId}
      userId={userId}
      onBack={() => setSelectedId(null)}
      onRead={handleRead}
    />
  ) : (
    <EmptyDetail onStartChat={() => setNewChatOpen(true)} />
  );

  const showDetailOnNarrow =
    settingsOpen || selectedId !== null;

  return (
    <div className="relative flex h-dvh min-h-0 w-full overflow-hidden bg-canvas">
      {/* ========================================================
          INVITE ERROR
          ======================================================== */}

      {inviteError ? (
        <div className="absolute left-1/2 top-4 z-[100] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2">
          <Banner
            tone="error"
            message={inviteError}
            action={{
              label: "Try again",
              onClick: () => {
                handledInviteRef.current = null;
                setInviteError(null);
                setInviteRetry((current) => current + 1);
              },
            }}
          />
        </div>
      ) : null}

      {/* ========================================================
          CONVERSATION RAIL
          ======================================================== */}

      <aside
        aria-label="Conversations"
        className={`min-h-0 flex-col border-r border-ink-150 bg-surface ${
          showDetailOnNarrow
            ? "hidden lg:flex"
            : "flex"
        } w-full lg:w-[22rem] lg:flex-none xl:w-[23.5rem]`}
      >
        {/* Brand / account header */}

        <header className="shrink-0 border-b border-ink-100 bg-surface">
          <div className="flex min-h-[5rem] items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <BrandLockup />

              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-300">
                  Private beta
                </span>

                {totalUnread > 0 ? (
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
              onClick={() => setNewChatOpen(true)}
              aria-label="New conversation"
              title="New conversation"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ink-150 bg-surface text-ink-700 transition hover:border-withra-200 hover:bg-withra-50 hover:text-withra-700"
            >
              <Icon
                name="compose"
                size={17}
              />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Your profile and settings"
              title="Settings"
              className="shrink-0 rounded-full border border-transparent p-0.5 transition hover:border-ink-150 hover:bg-ink-50"
            >
              <Avatar
                size="sm"
                uri={profile?.avatar_url}
                displayName={profile?.display_name}
                username={profile?.username}
                seed={userId}
              />
            </button>
          </div>
        </header>

        {/* Profile loading problem should never evict a valid session. */}

        {profileStatus === "error" && profileError ? (
          <div className="shrink-0 px-4 pt-3">
            <Banner
              tone="warning"
              message={`Your profile could not be loaded. ${profileError}`}
              action={{
                label: "Retry",
                onClick: reloadProfile,
              }}
            />
          </div>
        ) : null}

        {/* Conversation list owns the remaining rail height. */}

        <div className="min-h-0 flex-1 overflow-hidden">
          <ConversationList
            entries={entries}
            status={status}
            error={error}
            currentUserId={userId}
            selectedId={selectedId}
            onSelect={select}
            onRetry={retry}
            onStartChat={() => setNewChatOpen(true)}
          />
        </div>
      </aside>

      {/* ========================================================
          DETAIL PANE
          ======================================================== */}

      <main
        className={`min-h-0 min-w-0 flex-1 overflow-hidden ${
          showDetailOnNarrow
            ? "flex flex-col"
            : "hidden lg:flex lg:flex-col"
        }`}
      >
        {detailPane}
      </main>

      {/* ========================================================
          NEW CHAT
          ======================================================== */}

      <NewChatDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        currentUserId={userId}
        onOpened={(conversationId) => {
          setNewChatOpen(false);
          select(conversationId);

          /**
           * A newly-created conversation may not yet be present in the cached
           * inbox.
           */
          void refresh();
        }}
      />
    </div>
  );
}

/**
 * Desktop resting state before a conversation is chosen.
 */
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