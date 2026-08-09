"use client";

/**
 * Conversation state for the WITHRA web messenger.
 *
 * Messages are stored newest-first because the conversation UI uses a
 * bottom-anchored reversed timeline.
 *
 * Message history and attachment metadata are fetched separately so an
 * attachment issue can never make ordinary text history disappear.
 *
 * Message merging is deliberately pure. React development mode may invoke
 * state updater functions more than once, so no refs or other external state
 * are mutated from inside a state updater.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { randomId } from "./media";
import {
  processImage,
  removeAttachmentObject,
  uploadAttachment,
} from "./storage";
import { getSupabase } from "./supabase";
import type {
  AsyncStatus,
  Message,
  MessageAttachment,
  PendingAttachment,
  PendingMessage,
  Profile,
} from "./types";

const PAGE_SIZE = 30;

const MESSAGE_COLUMNS =
  "id, conversation_id, sender_id, body, created_at, edited_at";

const ATTACHMENT_COLUMNS =
  "id, message_id, conversation_id, uploader_id, storage_path, kind, mime_type, file_name, byte_size, width, height, created_at";

export function useConversation(conversationId: string, userId: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [counterpart, setCounterpart] = useState<Profile | null>(null);

  const [status, setStatus] = useState<AsyncStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);

  const mountedRef = useRef(true);
  const loadingOlderRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * Pure merge.
   *
   * Do not mutate refs from inside this updater. React Strict Mode may invoke
   * updater functions more than once during development.
   */
  const mergeMessages = useCallback((incoming: Message[]) => {
    if (incoming.length === 0) {
      return;
    }

    setMessages((current) => {
      const byId = new Map<string, Message>(
        current.map((message) => [message.id, message])
      );

      for (const message of incoming) {
        const existing = byId.get(message.id);

        if (!existing) {
          byId.set(message.id, message);
          continue;
        }

        byId.set(message.id, {
          ...existing,
          ...message,
          attachments: mergeAttachments(
            existing.attachments,
            message.attachments
          ),
        });
      }

      return Array.from(byId.values()).sort(
        (a, b) =>
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime()
      );
    });
  }, []);

  const loadInitial = useCallback(async () => {
    const supabase = getSupabase();

    const { data: memberRows, error: memberError } = await supabase
      .from("conversation_members")
      .select("user_id")
      .eq("conversation_id", conversationId);

    if (!mountedRef.current) {
      return;
    }

    if (memberError) {
      setStatus("error");
      setError(memberError.message);
      return;
    }

    const otherId = memberRows?.find(
      (row) => row.user_id !== userId
    )?.user_id;

    if (!otherId) {
      setStatus("error");
      setError("This conversation is no longer available.");
      return;
    }

    const [profileResult, historyResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url, deleted_at")
        .eq("id", otherId)
        .maybeSingle<Profile>(),

      fetchMessagePage(conversationId, null),
    ]);

    if (!mountedRef.current) {
      return;
    }

    if (profileResult.error) {
      setStatus("error");
      setError(profileResult.error.message);
      return;
    }

    if (historyResult.error) {
      setStatus("error");
      setError(historyResult.error);
      return;
    }

    setCounterpart(profileResult.data);
    mergeMessages(historyResult.messages);
    setHasOlder(historyResult.messages.length === PAGE_SIZE);
    setStatus("ready");
  }, [conversationId, mergeMessages, userId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInitial();
    }, 0);

    return () => {
      clearTimeout(timer);
    };
  }, [loadInitial]);

  const loadOlder = useCallback(async () => {
    if (
      loadingOlderRef.current ||
      !hasOlder ||
      messages.length === 0
    ) {
      return;
    }

    loadingOlderRef.current = true;
    setLoadingOlder(true);

    const oldest = messages[messages.length - 1];

    const result = await fetchMessagePage(
      conversationId,
      oldest.created_at
    );

    loadingOlderRef.current = false;

    if (!mountedRef.current) {
      return;
    }

    setLoadingOlder(false);

    if (result.error) {
      return;
    }

    mergeMessages(result.messages);
    setHasOlder(result.messages.length === PAGE_SIZE);
  }, [
    conversationId,
    hasOlder,
    mergeMessages,
    messages,
  ]);

  useEffect(() => {
    if (!conversationId) {
      return;
    }

    const supabase = getSupabase();

    const channel = supabase
      .channel(`conversation:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as Omit<Message, "attachments">;

          mergeMessages([
            {
              ...row,
              attachments: [],
            },
          ]);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "message_attachments",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const attachment = payload.new as MessageAttachment;

          setMessages((current) =>
            current.map((message) =>
              message.id === attachment.message_id
                ? {
                    ...message,
                    attachments: mergeAttachments(
                      message.attachments,
                      [attachment]
                    ),
                  }
                : message
            )
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId, mergeMessages]);

  const markRead = useCallback(async () => {
    await getSupabase().rpc("mark_conversation_read", {
      target_conversation_id: conversationId,
    });
  }, [conversationId]);

  const send = useCallback(
    async ({
      body,
      attachment,
    }: {
      body: string;
      attachment: PendingAttachment | null;
    }) => {
      const trimmed = body.trim();

      if (!trimmed && !attachment) {
        return;
      }

      const messageId = randomId();

      setPending((current) => [
        {
          id: messageId,
          body: trimmed,
          created_at: new Date().toISOString(),
          status: "sending",
          attachment,
        },
        ...current,
      ]);

      setSendError(null);

      const fail = (message: string) => {
        if (!mountedRef.current) {
          return;
        }

        setPending((current) =>
          current.map((item) =>
            item.id === messageId
              ? {
                  ...item,
                  status: "failed",
                  error: message,
                }
              : item
          )
        );

        setSendError(message);
      };

      let uploadedPath: string | null = null;
      let storedWidth = attachment?.width ?? null;
      let storedHeight = attachment?.height ?? null;

      if (attachment) {
        let payload: Blob = attachment.file;
        let mimeType = attachment.mime_type;

        if (attachment.kind === "image") {
          const processed = await processImage(attachment.file);

          payload = processed.blob;
          mimeType = processed.mimeType;

          if (processed.width > 0) {
            storedWidth = processed.width;
            storedHeight = processed.height;
          }
        }

        const upload = await uploadAttachment({
          conversationId,
          file: payload,
          mimeType,
        });

        if (!upload.ok) {
          fail(upload.error);
          return;
        }

        uploadedPath = upload.path;
        attachment.mime_type = mimeType;
        attachment.byte_size = payload.size;
      }

      const supabase = getSupabase();

      const {
        data: inserted,
        error: insertError,
      } = await supabase
        .from("messages")
        .insert({
          id: messageId,
          conversation_id: conversationId,
          sender_id: userId,
          body: trimmed,
        })
        .select(MESSAGE_COLUMNS)
        .single<Omit<Message, "attachments">>();

      if (insertError || !inserted) {
        if (uploadedPath) {
          await removeAttachmentObject(uploadedPath).catch(
            () => undefined
          );
        }

        fail(
          insertError?.message ??
            "That message could not be sent. Try again."
        );

        return;
      }

      let attachmentRows: MessageAttachment[] = [];

      if (attachment && uploadedPath) {
        const {
          data: row,
          error: attachmentError,
        } = await supabase
          .from("message_attachments")
          .insert({
            message_id: messageId,
            conversation_id: conversationId,
            uploader_id: userId,
            storage_path: uploadedPath,
            kind: attachment.kind,
            mime_type: attachment.mime_type,
            file_name: attachment.file_name,
            byte_size: attachment.byte_size,
            width: storedWidth,
            height: storedHeight,
          })
          .select(ATTACHMENT_COLUMNS)
          .single<MessageAttachment>();

        if (attachmentError || !row) {
          await removeAttachmentObject(uploadedPath).catch(
            () => undefined
          );

          if (mountedRef.current) {
            setSendError(
              "Your message was sent, but the attachment did not upload. Try attaching it again."
            );
          }
        } else {
          attachmentRows = [row];
        }
      }

      if (attachment) {
        URL.revokeObjectURL(attachment.preview_url);
      }

      if (!mountedRef.current) {
        return;
      }

      mergeMessages([
        {
          ...inserted,
          attachments: attachmentRows,
        },
      ]);

      setPending((current) =>
        current.filter((item) => item.id !== messageId)
      );
    },
    [
      conversationId,
      mergeMessages,
      userId,
    ]
  );

  const discardPending = useCallback(
    (pendingId: string) => {
      setPending((current) => {
        const target = current.find(
          (item) => item.id === pendingId
        );

        if (target?.attachment) {
          URL.revokeObjectURL(target.attachment.preview_url);
        }

        return current.filter(
          (item) => item.id !== pendingId
        );
      });

      setSendError(null);
    },
    []
  );

  const retryPending = useCallback(
    async (pendingId: string) => {
      const draft = pending.find(
        (item) => item.id === pendingId
      );

      if (!draft) {
        return;
      }

      setPending((current) =>
        current.filter((item) => item.id !== pendingId)
      );

      await send({
        body: draft.body,
        attachment: draft.attachment,
      });
    },
    [pending, send]
  );

  const retry = useCallback(() => {
    setStatus("loading");
    setError(null);
    void loadInitial();
  }, [loadInitial]);

  const clearSendError = useCallback(() => {
    setSendError(null);
  }, []);

  return {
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
  };
}

/**
 * Fetch one message-history page.
 *
 * Message rows are fetched first. Attachment metadata is fetched separately
 * and merged by message_id.
 */
async function fetchMessagePage(
  conversationId: string,
  before: string | null
): Promise<{
  messages: Message[];
  error: string | null;
}> {
  let query = getSupabase()
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .order("created_at", {
      ascending: false,
    })
    .limit(PAGE_SIZE);

  if (before) {
    query = query.lt("created_at", before);
  }

  const {
    data: messageData,
    error: messageError,
  } = await query;

  if (messageError) {
    return {
      messages: [],
      error: messageError.message,
    };
  }

  type MessageRow = Omit<Message, "attachments">;

  const rows = (messageData ?? []) as MessageRow[];

  if (rows.length === 0) {
    return {
      messages: [],
      error: null,
    };
  }

  const messageIds = rows.map((row) => row.id);

  const {
    data: attachmentData,
    error: attachmentError,
  } = await getSupabase()
    .from("message_attachments")
    .select(ATTACHMENT_COLUMNS)
    .in("message_id", messageIds)
    .order("created_at", {
      ascending: true,
    });

  const attachmentsByMessage = new Map<
    string,
    MessageAttachment[]
  >();

  if (!attachmentError) {
    for (const attachment of
      (attachmentData ?? []) as MessageAttachment[]) {
      const current =
        attachmentsByMessage.get(attachment.message_id) ?? [];

      current.push(attachment);

      attachmentsByMessage.set(
        attachment.message_id,
        current
      );
    }
  }

  const messages: Message[] = rows.map((row) => ({
    id: row.id,
    conversation_id: row.conversation_id,
    sender_id: row.sender_id,
    body: row.body,
    created_at: row.created_at,
    edited_at: row.edited_at,
    attachments:
      attachmentsByMessage.get(row.id) ?? [],
  }));

  return {
    messages,
    error: null,
  };
}

function mergeAttachments(
  existing: MessageAttachment[],
  incoming: MessageAttachment[]
): MessageAttachment[] {
  const byId = new Map(
    existing.map((item) => [item.id, item])
  );

  for (const attachment of incoming) {
    byId.set(attachment.id, attachment);
  }

  return Array.from(byId.values()).sort(
    (a, b) =>
      new Date(a.created_at).getTime() -
      new Date(b.created_at).getTime()
  );
}