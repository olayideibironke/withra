/**
 * Shared data shapes, mirroring the SQL schema in ../../../supabase and the
 * mobile app's src/lib/types.ts. Keeping the two in step by hand is deliberate:
 * a generated-types build step is more machinery than a two-client project of
 * this size needs.
 */

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  deleted_at: string | null;
};

export type PublicProfile = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

export type AttachmentKind = "image" | "file";

export type MessageAttachment = {
  id: string;
  message_id: string;
  conversation_id: string;
  uploader_id: string;
  storage_path: string;
  kind: AttachmentKind;
  mime_type: string;
  file_name: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  created_at: string;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  edited_at: string | null;
  attachments: MessageAttachment[];
};

export type PendingAttachment = {
  kind: AttachmentKind;
  file_name: string;
  mime_type: string;
  byte_size: number;
  /** Object URL for the pre-send preview. Revoked once the send settles. */
  preview_url: string;
  /** The browser File, uploaded directly by supabase-js. */
  file: File;
  width: number | null;
  height: number | null;
};

export type PendingMessage = {
  id: string;
  body: string;
  created_at: string;
  status: "sending" | "failed";
  attachment: PendingAttachment | null;
  error?: string;
};

/** One row from get_chat_inbox() (migration 006). */
export type InboxEntry = {
  conversation_id: string;
  conversation_updated_at: string;

  other_user_id: string;
  other_username: string | null;
  other_display_name: string | null;
  other_avatar_url: string | null;

  last_message_id: string | null;
  last_message_body: string | null;
  last_message_created_at: string | null;
  last_message_sender_id: string | null;
  last_message_attachment_kind: AttachmentKind | null;
  last_message_attachment_count: number;

  unread_count: number;
  last_read_at: string | null;
};

export type AsyncStatus = "idle" | "loading" | "ready" | "error";
