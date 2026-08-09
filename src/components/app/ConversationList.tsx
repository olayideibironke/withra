"use client";

/**
 * The conversation list pane.
 *
 * On desktop this is the persistent left column; on narrow screens it is the
 * whole screen and selecting a conversation replaces it. Rows are sized for
 * scanning — one line of name, one of preview — not styled as cards, which at
 * this density read as a dashboard.
 */

import { Icon } from "@/components/Brand";
import { Avatar, EmptyState, ErrorState, LoadingState } from "@/components/ui";
import {
  buildInboxPreview,
  formatRelativeTimestamp,
  resolveDisplayName,
} from "@/lib/format";
import type { AsyncStatus, InboxEntry } from "@/lib/types";

export function ConversationList({
  entries,
  status,
  error,
  currentUserId,
  selectedId,
  onSelect,
  onRetry,
  onStartChat,
}: {
  entries: InboxEntry[];
  status: AsyncStatus;
  error: string | null;
  currentUserId: string;
  selectedId: string | null;
  onSelect: (conversationId: string) => void;
  onRetry: () => void;
  onStartChat: () => void;
}) {
  if (status === "loading" || status === "idle") {
    return <LoadingState label="Loading conversations" />;
  }

  if (status === "error") {
    return (
      <ErrorState
        title="Conversations did not load"
        message={
          error ??
          "WITHRA could not reach your conversations. Check your connection."
        }
        onRetry={onRetry}
      />
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon="message"
        title="No conversations yet"
        description="Find someone by their username to start your first conversation."
        action={
          <button
            type="button"
            onClick={onStartChat}
            className="inline-flex min-h-11 items-center gap-2 rounded-field bg-violet-500 px-4 text-callout font-semibold text-white hover:bg-violet-600"
          >
            <Icon name="plus" size={17} />
            New conversation
          </button>
        }
      />
    );
  }

  return (
    <ul className="flex-1 overflow-y-auto scrollbar-slim">
      {entries.map((entry) => (
        <ConversationRow
          key={entry.conversation_id}
          entry={entry}
          currentUserId={currentUserId}
          selected={entry.conversation_id === selectedId}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

function ConversationRow({
  entry,
  currentUserId,
  selected,
  onSelect,
}: {
  entry: InboxEntry;
  currentUserId: string;
  selected: boolean;
  onSelect: (conversationId: string) => void;
}) {
  const name = resolveDisplayName(
    entry.other_display_name,
    entry.other_username
  );

  const preview = buildInboxPreview(entry, currentUserId);
  const timestamp = formatRelativeTimestamp(
    entry.last_message_created_at ?? entry.conversation_updated_at
  );

  const unread = entry.unread_count > 0;

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(entry.conversation_id)}
        aria-current={selected ? "true" : undefined}
        // One label carrying everything the row shows, so a screen reader
        // announces it as a unit rather than four disconnected fragments.
        aria-label={[
          name,
          unread
            ? `${entry.unread_count} unread ${
                entry.unread_count === 1 ? "message" : "messages"
              }`
            : null,
          preview,
          timestamp,
        ]
          .filter(Boolean)
          .join(". ")}
        className={`flex w-full items-center gap-3 border-b border-ink-100 px-4 py-3 text-left transition-colors ${
          selected ? "bg-violet-50" : "hover:bg-ink-50"
        }`}
      >
        <Avatar
          size="lg"
          uri={entry.other_avatar_url}
          displayName={entry.other_display_name}
          username={entry.other_username}
          seed={entry.other_user_id}
        />

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center justify-between gap-2">
            <span
              className={`truncate text-[0.9375rem] text-ink-900 ${
                unread ? "font-semibold" : "font-medium"
              }`}
            >
              {name}
            </span>

            <span
              className={`shrink-0 text-micro ${
                unread ? "font-semibold text-violet-500" : "text-ink-300"
              }`}
            >
              {timestamp}
            </span>
          </span>

          <span className="flex items-center gap-1.5">
            {entry.last_message_attachment_kind ? (
              <Icon
                name={
                  entry.last_message_attachment_kind === "image"
                    ? "image"
                    : "document"
                }
                size={14}
                className={unread ? "text-ink-500" : "text-ink-300"}
              />
            ) : null}

            <span
              className={`truncate text-footnote ${
                unread ? "font-medium text-ink-600" : "text-ink-400"
              }`}
            >
              {preview}
            </span>

            {unread ? (
              <span
                aria-hidden="true"
                className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-violet-500 px-1.5 text-micro font-semibold text-white"
              >
                {entry.unread_count > 99 ? "99+" : entry.unread_count}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}
