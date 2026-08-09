/**
 * Attachment and avatar constraints for the web client.
 *
 * Mirrors mobile/src/lib/media.ts. As there, this is a fast-feedback layer, not
 * the security boundary: the authoritative limits live in the Storage bucket
 * definitions and the message_attachments CHECK constraints.
 *
 * Executables, scripts, archives and browser-renderable markup (.html, .svg) are
 * deliberately absent from the allowlist.
 */

import type { AttachmentKind } from "./types";

export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MAX_DIMENSION = 512;
export const IMAGE_MAX_DIMENSION = 1920;
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

export const AVATAR_BUCKET = "avatars";
export const ATTACHMENT_BUCKET = "chat-attachments";

export const IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
] as const;

export const DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/rtf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
] as const;

export const ALLOWED_ATTACHMENT_MIME_TYPES: readonly string[] = [
  ...IMAGE_MIME_TYPES,
  ...DOCUMENT_MIME_TYPES,
];

/** `accept` attribute for the composer's file input. */
export const ATTACHMENT_ACCEPT = ALLOWED_ATTACHMENT_MIME_TYPES.join(",");
export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(",");

const extensionMimeTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  rtf: "application/rtf",
  doc: "application/msword",
  docx:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx:
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};

const mimeExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/rtf": "rtf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
};

export function extensionForMimeType(mimeType: string): string {
  return mimeExtensions[mimeType.toLowerCase()] ?? "bin";
}

export function mimeTypeFromFileName(fileName: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(fileName.trim());

  return match ? extensionMimeTypes[match[1].toLowerCase()] ?? null : null;
}

/**
 * Normalises the browser-reported type. Some platforms report an empty string or
 * `application/octet-stream` for perfectly ordinary files, so the extension is
 * used as a fallback.
 */
export function normaliseMimeType(
  reported: string | null | undefined,
  fileName: string
): string | null {
  const declared = reported?.split(";")[0]?.trim().toLowerCase();

  if (declared && declared !== "application/octet-stream") {
    return declared;
  }

  return mimeTypeFromFileName(fileName);
}

export function isImageMimeType(mimeType: string): boolean {
  return (IMAGE_MIME_TYPES as readonly string[]).includes(
    mimeType.toLowerCase()
  );
}

export function attachmentKindFor(mimeType: string): AttachmentKind {
  return isImageMimeType(mimeType) ? "image" : "file";
}

export type ValidationResult =
  | { ok: true; mimeType: string; kind: AttachmentKind }
  | { ok: false; reason: string };

export function validateAttachment(file: File): ValidationResult {
  const mimeType = normaliseMimeType(file.type, file.name);

  if (!mimeType) {
    return { ok: false, reason: "WITHRA could not identify that file type." };
  }

  if (!ALLOWED_ATTACHMENT_MIME_TYPES.includes(mimeType)) {
    return {
      ok: false,
      reason:
        "That file type is not supported. You can send photos, PDFs, and common documents.",
    };
  }

  if (file.size <= 0) {
    return { ok: false, reason: "That file appears to be empty." };
  }

  if (file.size > ATTACHMENT_MAX_BYTES) {
    return {
      ok: false,
      reason: `Files must be ${ATTACHMENT_LIMIT_LABEL} or smaller.`,
    };
  }

  return { ok: true, mimeType, kind: attachmentKindFor(mimeType) };
}

function formatLimit(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export const ATTACHMENT_LIMIT_LABEL = formatLimit(ATTACHMENT_MAX_BYTES);
export const AVATAR_LIMIT_LABEL = formatLimit(AVATAR_MAX_BYTES);

/**
 * Storage paths use a random uuid plus a type-derived extension. A user-supplied
 * filename never reaches the path, which removes traversal, collision and
 * content-disclosure concerns at once; the human name lives in the metadata row.
 */
export function buildAttachmentPath(
  conversationId: string,
  mimeType: string
): string {
  return `${conversationId}/${randomId()}.${extensionForMimeType(mimeType)}`;
}

export function buildAvatarPath(userId: string, mimeType: string): string {
  return `${userId}/${randomId()}.${extensionForMimeType(mimeType)}`;
}

/** v4 uuid from the browser CSPRNG. */
export function randomId(): string {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}
