"use client";

/**
 * WITHRA conversation pane.
 *
 * The pane owns the viewport directly:
 *
 *   header
 *   scrollable conversation history
 *   composer
 *
 * Message history remains newest-first internally and is rendered through a
 * reversed flex timeline so newly delivered messages remain naturally anchored
 * to the bottom.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AttachmentView, PendingAttachmentView } from "./Attachment";
import { Icon } from "@/components/Brand";
import {
  Avatar,
  Banner,
  ErrorState,
  IconButton,
  LoadingState,
  Spinner,
} from "@/components/ui";
import {
  formatClockTime,
  formatDayLabel,
  isDifferentDay,
  resolveDisplayName,
} from "@/lib/format";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_LIMIT_LABEL,
  attachmentKindFor,
  validateAttachment,
} from "@/lib/media";
import { measureImage } from "@/lib/storage";
import { useConversation } from "@/lib/useConversation";
import type { Message, PendingAttachment, PendingMessage } from "@/lib/types";

const MAX_BODY_LENGTH = 4000;
const RUN_WINDOW_MS = 5 * 60 * 1000;

export function Conversation({
  conversationId,
  userId,
  onBack,
  onRead,
}: {
  conversationId: string;
  userId: string;
  onBack: () => void;
  onRead: (conversationId: string) => void;
}) {
  const {
    messages,
    pending,
    counterpart,
    status,
    error,
    sendError,
    hasOlder,
    loadingOlder,
    loadOlder,
    send,
    retryPending,
    discardPending,
    markRead,
    retry,
    clearSendError,
  } = useConversation(conversationId, userId);

  const name = resolveDisplayName(
    counterpart?.display_name ?? null,
    counterpart?.username ?? null
  );

  const deleted = Boolean(counterpart?.deleted_at);

  const markedRef = useRef<string | null>(null);
  const newestId = messages[0]?.id ?? null;

  useEffect(() => {
    if (status !== "ready" || !newestId || markedRef.current === newestId) {
      return;
    }

    markedRef.current = newestId;

    void markRead().then(() => onRead(conversationId));
  }, [conversationId, markRead, newestId, onRead, status]);

  if (status === "loading") {
    return (
      <div className="flex h-dvh max-h-dvh min-h-0 w-full flex-col overflow-hidden bg-canvas">
        <Header name="Conversation" onBack={onBack} />

        <div className="min-h-0 flex-1 overflow-hidden">
          <LoadingState label="Opening conversation" />
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex h-dvh max-h-dvh min-h-0 w-full flex-col overflow-hidden bg-canvas">
        <Header name="Conversation" onBack={onBack} />

        <div className="min-h-0 flex-1 overflow-hidden">
          <ErrorState
            title="This conversation did not open"
            message={error ?? "WITHRA could not load this conversation."}
            onRetry={retry}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh max-h-dvh min-h-0 w-full flex-col overflow-hidden bg-canvas">
      <Header
        name={name}
        username={deleted ? null : counterpart?.username ?? null}
        avatarUrl={counterpart?.avatar_url ?? null}
        seed={counterpart?.id ?? null}
        deleted={deleted}
        onBack={onBack}
      />

      {sendError ? (
        <div className="relative z-10 shrink-0 px-4 pt-3">
          <div className="mx-auto w-full max-w-[52rem]">
            <Banner
              tone="error"
              message={sendError}
              action={{
                label: "Dismiss",
                onClick: clearSendError,
              }}
            />
          </div>
        </div>
      ) : null}

      <MessageList
        messages={messages}
        pending={pending}
        userId={userId}
        name={name}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={loadOlder}
        onRetryPending={retryPending}
        onDiscardPending={discardPending}
      />

      {deleted ? (
        <div className="relative z-20 shrink-0 border-t border-ink-100 bg-surface px-5 py-4 text-center">
          <p className="mx-auto max-w-lg text-footnote leading-relaxed text-ink-400">
            This person has deleted their WITHRA account. You can still read
            this conversation, but new messages cannot be delivered.
          </p>
        </div>
      ) : (
        <Composer recipientName={name} onSend={send} />
      )}
    </div>
  );
}

function Header({
  name,
  username,
  avatarUrl,
  seed,
  deleted = false,
  onBack,
}: {
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  seed?: string | null;
  deleted?: boolean;
  onBack: () => void;
}) {
  return (
    <header className="relative z-20 shrink-0 border-b border-ink-100 bg-surface">
      <div className="flex min-h-[4.6rem] items-center gap-3 px-4 lg:px-5">
        <IconButton
          name="arrow-left"
          label="Back to conversations"
          onClick={onBack}
          className="lg:hidden"
        />

        <Avatar
          size="md"
          uri={avatarUrl}
          displayName={name}
          username={username}
          seed={seed}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[0.98rem] font-semibold tracking-[-0.02em] text-ink-900">
              {name}
            </h2>

            {deleted ? (
              <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-micro font-medium text-ink-400">
                Deleted
              </span>
            ) : null}
          </div>

          {username ? (
            <span className="mt-0.5 truncate text-caption text-ink-400">
              @{username}
            </span>
          ) : (
            <span className="mt-0.5 text-caption text-ink-300">
              Direct conversation
            </span>
          )}
        </div>

        <div className="hidden items-center gap-2 rounded-full border border-ink-100 bg-panel px-3 py-1.5 lg:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
          <span className="text-micro font-medium text-ink-400">
            WITHRA
          </span>
        </div>
      </div>
    </header>
  );
}

function MessageList({
  messages,
  pending,
  userId,
  name,
  hasOlder,
  loadingOlder,
  onLoadOlder,
  onRetryPending,
  onDiscardPending,
}: {
  messages: Message[];
  pending: PendingMessage[];
  userId: string;
  name: string;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onRetryPending: (id: string) => void;
  onDiscardPending: (id: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleScroll = useCallback(() => {
    const element = scrollRef.current;

    if (!element || !hasOlder || loadingOlder) {
      return;
    }

    const distanceFromTop =
      element.scrollHeight - Math.abs(element.scrollTop) - element.clientHeight;

    if (distanceFromTop < 400) {
      onLoadOlder();
    }
  }, [hasOlder, loadingOlder, onLoadOlder]);

  const rows = useMemo(
    () => buildRows(messages, pending, userId),
    [messages, pending, userId]
  );

  if (rows.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 basis-0 items-center justify-center overflow-hidden px-6">
        <div className="flex max-w-sm flex-col items-center text-center">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-[1rem] bg-withra-100 text-withra-700">
            <Icon name="compose" size={19} />
          </div>

          <h3 className="text-[1.0625rem] font-semibold text-ink-900">
            Start talking to {name}
          </h3>

          <p className="mt-2 max-w-xs text-footnote leading-relaxed text-ink-400">
            Your messages will appear here as the conversation begins.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      role="log"
      aria-label={`Conversation with ${name}`}
      aria-live="polite"
      className="flex min-h-0 flex-1 basis-0 flex-col-reverse overflow-y-auto overscroll-contain scrollbar-slim"
    >
      <div className="mx-auto flex w-full max-w-[52rem] shrink-0 flex-col-reverse px-4 py-5 sm:px-5 lg:px-6">
        {rows.map((row) =>
          row.type === "day" ? (
            <DayDivider key={row.key} label={row.label} />
          ) : row.type === "pending" ? (
            <PendingBubble
              key={row.key}
              message={row.message}
              onRetry={() => onRetryPending(row.message.id)}
              onDiscard={() => onDiscardPending(row.message.id)}
            />
          ) : (
            <MessageBubble
              key={row.key}
              message={row.message}
              mine={row.mine}
              startsRun={row.startsRun}
              endsRun={row.endsRun}
            />
          )
        )}

        {loadingOlder ? (
          <div className="flex justify-center py-5 text-ink-300">
            <Spinner />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function DayDivider({ label }: { label: string }) {
  return (
    <div className="my-6 flex items-center gap-3">
      <div className="h-px flex-1 bg-ink-100" />

      <span className="shrink-0 text-micro font-medium text-ink-300">
        {label}
      </span>

      <div className="h-px flex-1 bg-ink-100" />
    </div>
  );
}

function MessageBubble({
  message,
  mine,
  startsRun,
  endsRun,
}: {
  message: Message;
  mine: boolean;
  startsRun: boolean;
  endsRun: boolean;
}) {
  const hasBody = message.body.trim().length > 0;
  const hasAttachments = message.attachments.length > 0;

  const imageOnly =
    hasAttachments && !hasBody && message.attachments[0].kind === "image";

  return (
    <div
      className={`flex ${
        mine ? "justify-end" : "justify-start"
      } ${startsRun ? "mt-3.5" : "mt-1"}`}
    >
      <div
        className={`flex max-w-[82%] flex-col gap-1 sm:max-w-[72%] lg:max-w-[68%] ${
          imageOnly ? "p-1" : "px-3.5 py-2.5"
        } ${
          mine
            ? `bg-withra-500 text-white ${
                startsRun
                  ? "rounded-[1.35rem] rounded-br-[0.55rem]"
                  : "rounded-[1.35rem] rounded-tr-[0.55rem] rounded-br-[0.55rem]"
              }`
            : `border border-ink-100 bg-surface text-ink-900 ${
                startsRun
                  ? "rounded-[1.35rem] rounded-bl-[0.55rem]"
                  : "rounded-[1.35rem] rounded-tl-[0.55rem] rounded-bl-[0.55rem]"
              }`
        }`}
      >
        {hasAttachments ? (
          <div className="flex flex-col gap-1">
            {message.attachments.map((attachment) => (
              <AttachmentView
                key={attachment.id}
                attachment={attachment}
                mine={mine}
              />
            ))}
          </div>
        ) : null}

        {hasBody ? (
          <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-[1.42]">
            {message.body}
          </p>
        ) : null}

        {endsRun ? (
          <span
            className={`mt-0.5 text-[0.625rem] leading-none ${
              mine
                ? "self-end text-white/65"
                : "self-start text-ink-300"
            } ${imageOnly ? "px-1.5 pb-1" : ""}`}
          >
            {formatClockTime(message.created_at)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function PendingBubble({
  message,
  onRetry,
  onDiscard,
}: {
  message: PendingMessage;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const failed = message.status === "failed";
  const hasBody = message.body.trim().length > 0;

  return (
    <div className="mt-3.5 flex flex-col items-end gap-1.5">
      <div
        className={`flex max-w-[82%] flex-col gap-1 rounded-[1.35rem] rounded-br-[0.55rem] bg-withra-500 px-3.5 py-2.5 text-white sm:max-w-[72%] lg:max-w-[68%] ${
          failed ? "opacity-75" : ""
        }`}
      >
        {message.attachment ? (
          <PendingAttachmentView attachment={message.attachment} />
        ) : null}

        {hasBody ? (
          <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-[1.42]">
            {message.body}
          </p>
        ) : null}

        <span className="mt-0.5 flex items-center gap-1 self-end text-[0.625rem]">
          {failed ? (
            <>
              <Icon name="warning" size={11} />
              Not sent
            </>
          ) : (
            <span className="text-white/65">Sending…</span>
          )}
        </span>
      </div>

      {failed ? (
        <div className="flex max-w-[72%] flex-col items-end gap-1.5">
          {message.error ? (
            <p role="alert" className="text-right text-micro text-danger-600">
              {message.error}
            </p>
          ) : null}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md text-micro font-semibold text-withra-600 hover:underline"
            >
              Try again
            </button>

            <button
              type="button"
              onClick={onDiscard}
              className="rounded-md text-micro font-semibold text-ink-400 hover:underline"
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Composer({
  recipientName,
  onSend,
}: {
  recipientName: string;
  onSend: (input: {
    body: string;
    attachment: PendingAttachment | null;
  }) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);

  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canSend = draft.trim().length > 0 || attachment !== null;

  const resize = useCallback(() => {
    const element = textareaRef.current;

    if (!element) {
      return;
    }

    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, []);

  const submit = () => {
    if (!canSend) {
      return;
    }

    const body = draft;
    const chosen = attachment;

    setDraft("");
    setAttachment(null);
    setError(null);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    });

    onSend({
      body,
      attachment: chosen,
    });
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setError(null);

    const validation = validateAttachment(file);

    if (!validation.ok) {
      setError(validation.reason);
      return;
    }

    const kind = attachmentKindFor(validation.mimeType);

    const dimensions =
      kind === "image"
        ? await measureImage(file)
        : {
            width: null,
            height: null,
          };

    if (attachment) {
      URL.revokeObjectURL(attachment.preview_url);
    }

    setAttachment({
      kind,
      file_name: file.name,
      mime_type: validation.mimeType,
      byte_size: file.size,
      preview_url: URL.createObjectURL(file),
      file,
      width: dimensions.width,
      height: dimensions.height,
    });

    textareaRef.current?.focus();
  };

  return (
    <div className="relative z-30 shrink-0 border-t border-ink-100 bg-surface px-3 py-3 sm:px-4">
      <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-2">
        {error ? <Banner tone="error" message={error} /> : null}

        {attachment ? (
          <div className="px-2 pt-1">
            <PendingAttachmentView
              attachment={attachment}
              onRemove={() => {
                URL.revokeObjectURL(attachment.preview_url);
                setAttachment(null);
              }}
            />
          </div>
        ) : null}

        <div className="flex items-end gap-2 rounded-[1.55rem] border border-ink-150 bg-panel p-1.5 transition focus-within:border-withra-300 focus-within:bg-surface">
          <input
            ref={inputRef}
            type="file"
            accept={ATTACHMENT_ACCEPT}
            onChange={(event) => {
              void handleFile(event.target.files?.[0]);
              event.target.value = "";
            }}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            aria-label={`Attach a photo or file, up to ${ATTACHMENT_LIMIT_LABEL}`}
            title="Attach a photo or file"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
          >
            <Icon name="paperclip" size={17} />
          </button>

          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              resize();
            }}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey) {
                return;
              }

              if (composingRef.current || event.nativeEvent.isComposing) {
                return;
              }

              event.preventDefault();
              submit();
            }}
            placeholder={`Message ${recipientName}`}
            aria-label={`Message ${recipientName}`}
            rows={1}
            maxLength={MAX_BODY_LENGTH}
            className="max-h-40 min-h-10 flex-1 resize-none border-0 bg-transparent px-1 py-2 text-[0.9375rem] leading-[1.4] text-ink-900 outline-none placeholder:text-ink-300"
          />

          <button
            type="button"
            onClick={submit}
            disabled={!canSend}
            aria-label="Send message"
            title="Send"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-withra-500 text-white transition hover:bg-withra-600 disabled:bg-ink-150 disabled:text-ink-300"
          >
            <Icon name="arrow-up" size={17} />
          </button>
        </div>

        {draft.length > MAX_BODY_LENGTH - 200 ? (
          <p className="self-end pr-3 text-micro text-ink-400">
            {MAX_BODY_LENGTH - draft.length} characters left
          </p>
        ) : null}
      </div>
    </div>
  );
}

type Row =
  | {
      type: "pending";
      key: string;
      message: PendingMessage;
    }
  | {
      type: "message";
      key: string;
      message: Message;
      mine: boolean;
      startsRun: boolean;
      endsRun: boolean;
    }
  | {
      type: "day";
      key: string;
      label: string;
    };

function buildRows(
  messages: Message[],
  pending: PendingMessage[],
  userId: string
): Row[] {
  const rows: Row[] = pending.map((draft) => ({
    type: "pending" as const,
    key: `pending-${draft.id}`,
    message: draft,
  }));

  messages.forEach((message, index) => {
    const newer = messages[index - 1];
    const older = messages[index + 1];

    const withinRun = (a: Message, b: Message) =>
      a.sender_id === b.sender_id &&
      Math.abs(
        new Date(a.created_at).getTime() -
          new Date(b.created_at).getTime()
      ) < RUN_WINDOW_MS &&
      !isDifferentDay(a.created_at, b.created_at);

    rows.push({
      type: "message",
      key: message.id,
      message,
      mine: message.sender_id === userId,
      startsRun: !older || !withinRun(message, older),
      endsRun: !newer || !withinRun(message, newer),
    });

    if (!older || isDifferentDay(message.created_at, older.created_at)) {
      rows.push({
        type: "day",
        key: `day-${message.id}`,
        label: formatDayLabel(message.created_at),
      });
    }
  });

  return rows;
}