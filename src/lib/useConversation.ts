"use client";

/**
 * WITHRA conversation state.
 *
 * Supports both message-storage generations:
 *
 *   encryption_version = 0
 *     Current private/server-readable messaging.
 *
 *   encryption_version = 1
 *     WITHRA E2EE v1.
 *     Plaintext exists only in participant browsers.
 *
 * The UI continues receiving Message.body as readable text. For E2EE rows,
 * body is produced locally by decrypting ciphertext before the Message object
 * enters React state.
 *
 * IMPORTANT:
 * Attachments are intentionally blocked in E2EE conversations until the
 * attachment-encryption layer is complete.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  ensureConversationKeyAvailable,
} from "./e2ee-conversation";
import {
  decryptMessage,
  encryptMessage,
} from "./e2ee-message";
import {
  ensureE2EERegistration,
} from "./e2ee-registration";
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
  "id, conversation_id, sender_id, body, ciphertext, nonce, encryption_version, key_epoch, sender_device_id, created_at, edited_at";

const ATTACHMENT_COLUMNS =
  "id, message_id, conversation_id, uploader_id, storage_path, kind, mime_type, file_name, byte_size, width, height, created_at";

/* ==========================================================================
   Types
   ========================================================================== */

type ConversationSecurity = {
  encryptionVersion: number;
  currentKeyEpoch: number;
  enabledAt: string | null;
};

type RawMessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;

  body: string | null;

  ciphertext: string | null;
  nonce: string | null;

  encryption_version: number;

  key_epoch: number | null;
  sender_device_id: string | null;

  created_at: string;
  edited_at: string | null;
};

type RawMessageWithAttachments =
  RawMessageRow & {
    message_attachments:
      | MessageAttachment[]
      | null;
  };

/* ==========================================================================
   Hook
   ========================================================================== */

export function useConversation(
  conversationId: string,
  userId: string
) {
  const [
    messages,
    setMessages,
  ] = useState<Message[]>([]);

  const [
    pending,
    setPending,
  ] = useState<PendingMessage[]>(
    []
  );

  const [
    counterpart,
    setCounterpart,
  ] = useState<Profile | null>(
    null
  );

  const [
    security,
    setSecurity,
  ] = useState<ConversationSecurity>({
    encryptionVersion: 0,
    currentKeyEpoch: 0,
    enabledAt: null,
  });

  const [
    status,
    setStatus,
  ] = useState<AsyncStatus>(
    "loading"
  );

  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );

  const [
    sendError,
    setSendError,
  ] = useState<string | null>(
    null
  );

  const [
    loadingOlder,
    setLoadingOlder,
  ] = useState(false);

  const [
    hasOlder,
    setHasOlder,
  ] = useState(false);

  const mountedRef =
    useRef(true);

  const loadingOlderRef =
    useRef(false);

  /* ------------------------------------------------------------------------
     Mount state
     ------------------------------------------------------------------------ */

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  /* ------------------------------------------------------------------------
     Pure message merge
     ------------------------------------------------------------------------ */

  /**
   * Deliberately pure with respect to external refs.
   *
   * React Strict Mode may invoke state updater functions more than once during
   * development. Mutating a seen-id ref inside the updater previously caused
   * legitimate history rows to disappear.
   */
  const mergeMessages =
    useCallback(
      (
        incoming: Message[]
      ) => {
        if (
          incoming.length === 0
        ) {
          return;
        }

        setMessages(
          (current) => {
            const byId =
              new Map<
                string,
                Message
              >();

            for (
              const message of
              current
            ) {
              byId.set(
                message.id,
                message
              );
            }

            for (
              const message of
              incoming
            ) {
              const existing =
                byId.get(
                  message.id
                );

              if (!existing) {
                byId.set(
                  message.id,
                  message
                );

                continue;
              }

              byId.set(
                message.id,
                {
                  ...existing,
                  ...message,

                  attachments:
                    mergeAttachments(
                      existing.attachments,
                      message.attachments
                    ),
                }
              );
            }

            return Array.from(
              byId.values()
            ).sort(
              (a, b) =>
                new Date(
                  b.created_at
                ).getTime() -
                new Date(
                  a.created_at
                ).getTime()
            );
          }
        );
      },
      []
    );

  /* ------------------------------------------------------------------------
     Security state
     ------------------------------------------------------------------------ */

  const loadSecurity =
    useCallback(
      async (): Promise<ConversationSecurity> => {
        const {
          data,
          error:
            securityError,
        } =
          await getSupabase().rpc(
            "get_conversation_e2ee_state",
            {
              target_conversation_id:
                conversationId,
            }
          );

        if (
          securityError
        ) {
          throw new Error(
            securityError.message
          );
        }

        if (
          typeof data !==
            "object" ||
          data === null ||
          Array.isArray(data)
        ) {
          throw new Error(
            "WITHRA received an invalid conversation security state."
          );
        }

        const row =
          data as Record<
            string,
            unknown
          >;

        const encryptionVersion =
          typeof row.encryption_version ===
          "number"
            ? row.encryption_version
            : 0;

        const currentKeyEpoch =
          typeof row.current_key_epoch ===
          "number"
            ? row.current_key_epoch
            : 0;

        const enabledAt =
          typeof row.e2ee_enabled_at ===
          "string"
            ? row.e2ee_enabled_at
            : null;

        if (
          encryptionVersion !==
            0 &&
          encryptionVersion !==
            1
        ) {
          throw new Error(
            `WITHRA cannot open conversation encryption version ${encryptionVersion}.`
          );
        }

        return {
          encryptionVersion,
          currentKeyEpoch,
          enabledAt,
        };
      },
      [conversationId]
    );

  /* ------------------------------------------------------------------------
     Initial load
     ------------------------------------------------------------------------ */

  const loadInitial =
    useCallback(
      async () => {
        const supabase =
          getSupabase();

        const {
          data: memberRows,
          error: memberError,
        } = await supabase
          .from(
            "conversation_members"
          )
          .select("user_id")
          .eq(
            "conversation_id",
            conversationId
          );

        if (
          !mountedRef.current
        ) {
          return;
        }

        if (memberError) {
          setStatus("error");
          setError(
            memberError.message
          );
          return;
        }

        const otherId =
          memberRows?.find(
            (row) =>
              row.user_id !==
              userId
          )?.user_id;

        if (!otherId) {
          setStatus("error");
          setError(
            "This conversation is no longer available."
          );
          return;
        }

        try {
          const conversationSecurity =
            await loadSecurity();

          /**
           * If this conversation is E2EE, the local conversation key must be
           * available before history can be decrypted.
           */
          if (
            conversationSecurity.encryptionVersion ===
            1
          ) {
            if (
              conversationSecurity.currentKeyEpoch <=
              0
            ) {
              throw new Error(
                "WITHRA found an encrypted conversation without a valid key epoch."
              );
            }

            await ensureConversationKeyAvailable(
              {
                userId,
                conversationId,

                keyEpoch:
                  conversationSecurity.currentKeyEpoch,
              }
            );
          }

          const [
            profileResult,
            historyResult,
          ] =
            await Promise.all([
              supabase
                .from(
                  "profiles"
                )
                .select(
                  "id, username, display_name, avatar_url, deleted_at"
                )
                .eq(
                  "id",
                  otherId
                )
                .maybeSingle<Profile>(),

              fetchMessagePage(
                conversationId,
                userId,
                null
              ),
            ]);

          if (
            !mountedRef.current
          ) {
            return;
          }

          if (
            profileResult.error
          ) {
            setStatus(
              "error"
            );

            setError(
              profileResult.error
                .message
            );

            return;
          }

          if (
            historyResult.error
          ) {
            setStatus(
              "error"
            );

            setError(
              historyResult.error
            );

            return;
          }

          setSecurity(
            conversationSecurity
          );

          setCounterpart(
            profileResult.data
          );

          mergeMessages(
            historyResult.messages
          );

          setHasOlder(
            historyResult
              .messages.length ===
              PAGE_SIZE
          );

          setStatus("ready");
        } catch (caught) {
          if (
            !mountedRef.current
          ) {
            return;
          }

          setStatus("error");

          setError(
            caught instanceof
              Error
              ? caught.message
              : "WITHRA could not prepare this conversation securely."
          );
        }
      },
      [
        conversationId,
        loadSecurity,
        mergeMessages,
        userId,
      ]
    );

  useEffect(() => {
    const timer =
      setTimeout(() => {
        void loadInitial();
      }, 0);

    return () =>
      clearTimeout(timer);
  }, [loadInitial]);

  /* ------------------------------------------------------------------------
     Older history
     ------------------------------------------------------------------------ */

  const loadOlder =
    useCallback(
      async () => {
        if (
          loadingOlderRef.current ||
          !hasOlder ||
          messages.length ===
            0
        ) {
          return;
        }

        loadingOlderRef.current =
          true;

        setLoadingOlder(true);

        const oldest =
          messages[
            messages.length -
              1
          ];

        const result =
          await fetchMessagePage(
            conversationId,
            userId,
            oldest.created_at
          );

        loadingOlderRef.current =
          false;

        if (
          !mountedRef.current
        ) {
          return;
        }

        setLoadingOlder(false);

        if (result.error) {
          return;
        }

        mergeMessages(
          result.messages
        );

        setHasOlder(
          result.messages
            .length ===
            PAGE_SIZE
        );
      },
      [
        conversationId,
        hasOlder,
        mergeMessages,
        messages,
        userId,
      ]
    );

  /* ------------------------------------------------------------------------
     Realtime
     ------------------------------------------------------------------------ */

  useEffect(() => {
    if (!conversationId) {
      return;
    }

    const supabase =
      getSupabase();

    const channel =
      supabase
        .channel(
          `conversation:${conversationId}`
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",

            filter:
              `conversation_id=eq.${conversationId}`,
          },
          (payload) => {
            const row =
              payload.new as RawMessageRow;

            void (async () => {
              try {
                const message =
                  await decodeMessageRow(
                    row,
                    userId,
                    []
                  );

                if (
                  !mountedRef.current
                ) {
                  return;
                }

                mergeMessages([
                  message,
                ]);
              } catch (caught) {
                if (
                  !mountedRef.current
                ) {
                  return;
                }

                setSendError(
                  caught instanceof
                    Error
                    ? caught.message
                    : "WITHRA could not decrypt an incoming message."
                );
              }
            })();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",

            table:
              "message_attachments",

            filter:
              `conversation_id=eq.${conversationId}`,
          },
          (payload) => {
            const attachment =
              payload.new as MessageAttachment;

            setMessages(
              (current) =>
                current.map(
                  (message) =>
                    message.id ===
                    attachment.message_id
                      ? {
                          ...message,

                          attachments:
                            mergeAttachments(
                              message.attachments,
                              [
                                attachment,
                              ]
                            ),
                        }
                      : message
                )
            );
          }
        )
        .subscribe();

    return () => {
      void supabase.removeChannel(
        channel
      );
    };
  }, [
    conversationId,
    mergeMessages,
    userId,
  ]);

  /* ------------------------------------------------------------------------
     Read state
     ------------------------------------------------------------------------ */

  const markRead =
    useCallback(
      async () => {
        await getSupabase().rpc(
          "mark_conversation_read",
          {
            target_conversation_id:
              conversationId,
          }
        );
      },
      [conversationId]
    );

  /* ------------------------------------------------------------------------
     Send
     ------------------------------------------------------------------------ */

  const send =
    useCallback(
      async ({
        body,
        attachment,
      }: {
        body: string;
        attachment:
          | PendingAttachment
          | null;
      }) => {
        const trimmed =
          body.trim();

        if (
          !trimmed &&
          !attachment
        ) {
          return;
        }

        const messageId =
          randomId();

        setPending(
          (current) => [
            {
              id: messageId,
              body: trimmed,

              created_at:
                new Date().toISOString(),

              status:
                "sending",

              attachment,
            },
            ...current,
          ]
        );

        setSendError(null);

        const fail = (
          message: string
        ) => {
          if (
            !mountedRef.current
          ) {
            return;
          }

          setPending(
            (current) =>
              current.map(
                (item) =>
                  item.id ===
                  messageId
                    ? {
                        ...item,

                        status:
                          "failed",

                        error:
                          message,
                      }
                    : item
              )
          );

          setSendError(
            message
          );
        };

        /* --------------------------------------------------------------
           E2EE v1
           -------------------------------------------------------------- */

        if (
          security.encryptionVersion ===
          1
        ) {
          if (attachment) {
            fail(
              "Encrypted file sharing is not enabled yet. Send the text message without the attachment for now."
            );

            return;
          }

          if (!trimmed) {
            fail(
              "Enter a message before sending."
            );

            return;
          }

          if (
            security.currentKeyEpoch <=
            0
          ) {
            fail(
              "WITHRA could not find the active encryption key for this conversation."
            );

            return;
          }

          try {
            await ensureConversationKeyAvailable(
              {
                userId,
                conversationId,

                keyEpoch:
                  security.currentKeyEpoch,
              }
            );

            const registration =
              await ensureE2EERegistration(
                userId
              );

            const encrypted =
              await encryptMessage({
                userId,
                conversationId,

                senderDeviceId:
                  registration
                    .bundle
                    .device.id,

                plaintext:
                  trimmed,

                messageId,

                keyEpoch:
                  security.currentKeyEpoch,
              });

            const {
              data: inserted,
              error:
                insertError,
            } =
              await getSupabase()
                .from(
                  "messages"
                )
                .insert({
                  id:
                    encrypted.messageId,

                  conversation_id:
                    encrypted.conversationId,

                  sender_id:
                    encrypted.senderId,

                  body:
                    null,

                  ciphertext:
                    encrypted.ciphertext,

                  nonce:
                    encrypted.nonce,

                  encryption_version:
                    encrypted.encryptionVersion,

                  key_epoch:
                    encrypted.keyEpoch,

                  sender_device_id:
                    encrypted.senderDeviceId,
                })
                .select(
                  MESSAGE_COLUMNS
                )
                .single<RawMessageRow>();

            if (
              insertError ||
              !inserted
            ) {
              fail(
                insertError?.message ??
                  "That encrypted message could not be sent. Try again."
              );

              return;
            }

            const decoded =
              await decodeMessageRow(
                inserted,
                userId,
                []
              );

            if (
              !mountedRef.current
            ) {
              return;
            }

            mergeMessages([
              decoded,
            ]);

            setPending(
              (current) =>
                current.filter(
                  (item) =>
                    item.id !==
                    messageId
                )
            );

            return;
          } catch (caught) {
            fail(
              caught instanceof
                Error
                ? caught.message
                : "WITHRA could not encrypt this message."
            );

            return;
          }
        }

        /* --------------------------------------------------------------
           Version 0 private messaging
           -------------------------------------------------------------- */

        let uploadedPath:
          | string
          | null = null;

        let storedWidth =
          attachment?.width ??
          null;

        let storedHeight =
          attachment?.height ??
          null;

        if (attachment) {
          let payload: Blob =
            attachment.file;

          let mimeType =
            attachment.mime_type;

          if (
            attachment.kind ===
            "image"
          ) {
            const processed =
              await processImage(
                attachment.file
              );

            payload =
              processed.blob;

            mimeType =
              processed.mimeType;

            if (
              processed.width >
              0
            ) {
              storedWidth =
                processed.width;

              storedHeight =
                processed.height;
            }
          }

          const upload =
            await uploadAttachment({
              conversationId,
              file: payload,
              mimeType,
            });

          if (!upload.ok) {
            fail(
              upload.error
            );
            return;
          }

          uploadedPath =
            upload.path;

          attachment.mime_type =
            mimeType;

          attachment.byte_size =
            payload.size;
        }

        const supabase =
          getSupabase();

        const {
          data: inserted,
          error:
            insertError,
        } = await supabase
          .from("messages")
          .insert({
            id: messageId,

            conversation_id:
              conversationId,

            sender_id:
              userId,

            body:
              trimmed,
          })
          .select(
            MESSAGE_COLUMNS
          )
          .single<RawMessageRow>();

        if (
          insertError ||
          !inserted
        ) {
          if (uploadedPath) {
            await removeAttachmentObject(
              uploadedPath
            ).catch(
              () => undefined
            );
          }

          fail(
            insertError?.message ??
              "That message could not be sent. Try again."
          );

          return;
        }

        let attachmentRows:
          MessageAttachment[] =
          [];

        if (
          attachment &&
          uploadedPath
        ) {
          const {
            data: row,
            error:
              attachmentError,
          } = await supabase
            .from(
              "message_attachments"
            )
            .insert({
              message_id:
                messageId,

              conversation_id:
                conversationId,

              uploader_id:
                userId,

              storage_path:
                uploadedPath,

              kind:
                attachment.kind,

              mime_type:
                attachment.mime_type,

              file_name:
                attachment.file_name,

              byte_size:
                attachment.byte_size,

              width:
                storedWidth,

              height:
                storedHeight,
            })
            .select(
              ATTACHMENT_COLUMNS
            )
            .single<MessageAttachment>();

          if (
            attachmentError ||
            !row
          ) {
            await removeAttachmentObject(
              uploadedPath
            ).catch(
              () => undefined
            );

            if (
              mountedRef.current
            ) {
              setSendError(
                "Your message was sent, but the attachment did not upload. Try attaching it again."
              );
            }
          } else {
            attachmentRows = [
              row,
            ];
          }
        }

        if (attachment) {
          URL.revokeObjectURL(
            attachment.preview_url
          );
        }

        if (
          !mountedRef.current
        ) {
          return;
        }

        const decoded =
          await decodeMessageRow(
            inserted,
            userId,
            attachmentRows
          );

        mergeMessages([
          decoded,
        ]);

        setPending(
          (current) =>
            current.filter(
              (item) =>
                item.id !==
                messageId
            )
        );
      },
      [
        conversationId,
        mergeMessages,
        security.currentKeyEpoch,
        security.encryptionVersion,
        userId,
      ]
    );

  /* ------------------------------------------------------------------------
     Pending message actions
     ------------------------------------------------------------------------ */

  const discardPending =
    useCallback(
      (
        pendingId: string
      ) => {
        setPending(
          (current) => {
            const target =
              current.find(
                (item) =>
                  item.id ===
                  pendingId
              );

            if (
              target?.attachment
            ) {
              URL.revokeObjectURL(
                target.attachment
                  .preview_url
              );
            }

            return current.filter(
              (item) =>
                item.id !==
                pendingId
            );
          }
        );

        setSendError(null);
      },
      []
    );

  const retryPending =
    useCallback(
      async (
        pendingId: string
      ) => {
        const draft =
          pending.find(
            (item) =>
              item.id ===
              pendingId
          );

        if (!draft) {
          return;
        }

        setPending(
          (current) =>
            current.filter(
              (item) =>
                item.id !==
                pendingId
            )
        );

        await send({
          body:
            draft.body,

          attachment:
            draft.attachment,
        });
      },
      [
        pending,
        send,
      ]
    );

  /* ------------------------------------------------------------------------
     Retry load
     ------------------------------------------------------------------------ */

  const retry =
    useCallback(() => {
      setStatus("loading");
      setError(null);

      void loadInitial();
    }, [loadInitial]);

  return {
    messages,
    pending,
    counterpart,

    status,
    error,
    sendError,

    hasOlder,
    loadingOlder,

    encryptionVersion:
      security.encryptionVersion,

    currentKeyEpoch:
      security.currentKeyEpoch,

    e2eeEnabledAt:
      security.enabledAt,

    attachmentsEncrypted:
      false,

    loadOlder,
    send,

    retryPending,
    discardPending,

    markRead,
    retry,

    clearSendError:
      useCallback(
        () =>
          setSendError(null),
        []
      ),
  };
}

/* ==========================================================================
   Message history
   ========================================================================== */

async function fetchMessagePage(
  conversationId: string,
  userId: string,
  before: string | null
): Promise<{
  messages: Message[];
  error: string | null;
}> {
  let query =
    getSupabase()
      .from("messages")
      .select(
        `${MESSAGE_COLUMNS}, message_attachments(${ATTACHMENT_COLUMNS})`
      )
      .eq(
        "conversation_id",
        conversationId
      )
      .order(
        "created_at",
        {
          ascending: false,
        }
      )
      .limit(PAGE_SIZE);

  if (before) {
    query =
      query.lt(
        "created_at",
        before
      );
  }

  const {
    data,
    error,
  } = await query;

  if (error) {
    return {
      messages: [],
      error: error.message,
    };
  }

  try {
    const rows =
      (data ??
        []) as RawMessageWithAttachments[];

    const messages =
      await Promise.all(
        rows.map(
          (row) =>
            decodeMessageRow(
              row,
              userId,

              (
                row.message_attachments ??
                []
              )
                .slice()
                .sort(
                  (a, b) =>
                    new Date(
                      a.created_at
                    ).getTime() -
                    new Date(
                      b.created_at
                    ).getTime()
                )
            )
        )
      );

    return {
      messages,
      error: null,
    };
  } catch (caught) {
    return {
      messages: [],

      error:
        caught instanceof
          Error
          ? caught.message
          : "WITHRA could not decrypt this conversation.",
    };
  }
}

/* ==========================================================================
   Decode a server row
   ========================================================================== */

async function decodeMessageRow(
  row: RawMessageRow,
  userId: string,
  attachments: MessageAttachment[]
): Promise<Message> {
  if (
    row.encryption_version ===
    0
  ) {
    return {
      id:
        row.id,

      conversation_id:
        row.conversation_id,

      sender_id:
        row.sender_id,

      body:
        row.body ?? "",

      created_at:
        row.created_at,

      edited_at:
        row.edited_at,

      attachments,
    };
  }

  if (
    row.encryption_version !==
    1
  ) {
    throw new Error(
      `WITHRA cannot read message encryption version ${row.encryption_version}.`
    );
  }

  if (
    row.body !== null
  ) {
    throw new Error(
      "WITHRA rejected an encrypted message that also contains a plaintext body."
    );
  }

  if (
    !row.ciphertext ||
    !row.nonce ||
    !row.sender_device_id ||
    !row.key_epoch
  ) {
    throw new Error(
      "WITHRA found an incomplete encrypted message."
    );
  }

  const body =
    await decryptMessage({
      userId,

      messageId:
        row.id,

      conversationId:
        row.conversation_id,

      senderId:
        row.sender_id,

      senderDeviceId:
        row.sender_device_id,

      ciphertext:
        row.ciphertext,

      nonce:
        row.nonce,

      encryptionVersion:
        row.encryption_version,

      keyEpoch:
        row.key_epoch,
    });

  return {
    id:
      row.id,

    conversation_id:
      row.conversation_id,

    sender_id:
      row.sender_id,

    body,

    created_at:
      row.created_at,

    edited_at:
      row.edited_at,

    attachments,
  };
}

/* ==========================================================================
   Attachments
   ========================================================================== */

function mergeAttachments(
  existing:
    MessageAttachment[],
  incoming:
    MessageAttachment[]
): MessageAttachment[] {
  const byId =
    new Map(
      existing.map(
        (item) => [
          item.id,
          item,
        ]
      )
    );

  for (
    const attachment of
    incoming
  ) {
    byId.set(
      attachment.id,
      attachment
    );
  }

  return Array.from(
    byId.values()
  ).sort(
    (a, b) =>
      new Date(
        a.created_at
      ).getTime() -
      new Date(
        b.created_at
      ).getTime()
  );
}