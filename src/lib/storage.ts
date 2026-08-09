/**
 * Storage access for the web client.
 *
 * Uploads go through the user's own authenticated Supabase client, so every write
 * is checked by the Storage policies in supabase/007_storage.sql. No privileged
 * key exists in the browser bundle.
 */

import {
  ATTACHMENT_BUCKET,
  AVATAR_BUCKET,
  AVATAR_MAX_DIMENSION,
  IMAGE_MAX_DIMENSION,
  SIGNED_URL_TTL_SECONDS,
  buildAttachmentPath,
  buildAvatarPath,
} from "./media";
import { getSupabase } from "./supabase";

export type ProcessedImage = {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
};

/**
 * Downscales an image and re-encodes it as JPEG using a canvas.
 *
 * Two reasons, same as on mobile: a phone photo is several megabytes and would
 * exhaust a free storage tier quickly, and HEIC does not decode in most
 * browsers. Re-encoding also strips EXIF, so GPS coordinates in a photo never
 * reach the server.
 *
 * If the browser cannot decode the file (an HEIC in a browser without support),
 * the original is returned unchanged rather than failing the send — the file is
 * still within the size limit and the recipient's client may handle it.
 */
export async function processImage(
  file: File,
  maxDimension = IMAGE_MAX_DIMENSION,
  quality = 0.82
): Promise<ProcessedImage> {
  try {
    const bitmap = await createImageBitmap(file);

    const scale = Math.min(
      maxDimension / Math.max(bitmap.width, bitmap.height),
      1
    );

    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas is unavailable.");
    }

    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", quality);
    });

    if (!blob) {
      throw new Error("The image could not be encoded.");
    }

    return { blob, width, height, mimeType: "image/jpeg" };
  } catch {
    // Undecodable in this browser. Pass the original through untouched.
    return {
      blob: file,
      width: 0,
      height: 0,
      mimeType: file.type || "application/octet-stream",
    };
  }
}

/** Intrinsic dimensions of an image file, or nulls when undecodable. */
export async function measureImage(
  file: File
): Promise<{ width: number | null; height: number | null }> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };

    bitmap.close();

    return size;
  } catch {
    return { width: null, height: null };
  }
}

export async function uploadAvatar(
  userId: string,
  file: File
): Promise<{ publicUrl: string; path: string }> {
  const processed = await processImage(file, AVATAR_MAX_DIMENSION, 0.85);
  const path = buildAvatarPath(userId, processed.mimeType);
  const supabase = getSupabase();

  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, processed.blob, {
      contentType: processed.mimeType,
      upsert: false,
    });

  if (error) {
    throw new Error(describeStorageError(error.message));
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);

  return { publicUrl, path };
}

/** Recovers the object path from a public avatar URL so it can be cleaned up. */
export function avatarPathFromPublicUrl(url: string | null): string | null {
  if (!url) {
    return null;
  }

  const marker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
  const index = url.indexOf(marker);

  if (index === -1) {
    return null;
  }

  const path = url.slice(index + marker.length).split("?")[0];

  return path.length > 0 ? decodeURIComponent(path) : null;
}

/** Best-effort removal of a replaced avatar. Never throws. */
export async function removeAvatarObject(publicUrl: string | null) {
  const path = avatarPathFromPublicUrl(publicUrl);

  if (!path) {
    return;
  }

  await getSupabase().storage.from(AVATAR_BUCKET).remove([path]);
}

type UploadOutcome = { ok: true; path: string } | { ok: false; error: string };

/**
 * Uploads a conversation attachment to the private bucket.
 *
 * The object is written before the message row exists, which is why the Storage
 * policy authorises on the conversation id embedded in the path.
 */
export async function uploadAttachment(input: {
  conversationId: string;
  file: Blob;
  mimeType: string;
}): Promise<UploadOutcome> {
  const path = buildAttachmentPath(input.conversationId, input.mimeType);

  const { error } = await getSupabase()
    .storage.from(ATTACHMENT_BUCKET)
    .upload(path, input.file, {
      contentType: input.mimeType,
      upsert: false,
    });

  if (error) {
    return { ok: false, error: describeStorageError(error.message) };
  }

  return { ok: true, path };
}

/** Removes an attachment object, used to roll back an incomplete send. */
export async function removeAttachmentObject(path: string) {
  await getSupabase().storage.from(ATTACHMENT_BUCKET).remove([path]);
}

/**
 * Signed URL for a private attachment. Signing succeeds only when the caller
 * could already read the object under the membership-checked Storage policy, so
 * guessing a path grants nothing.
 */
export async function createAttachmentUrl(
  path: string
): Promise<string | null> {
  const { data, error } = await getSupabase()
    .storage.from(ATTACHMENT_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  return error || !data?.signedUrl ? null : data.signedUrl;
}

/**
 * Signed download URL. `download` sets a Content-Disposition so the browser
 * saves the file under its original name rather than the uuid object key.
 */
export async function createAttachmentDownloadUrl(
  path: string,
  fileName: string
): Promise<string | null> {
  const { data, error } = await getSupabase()
    .storage.from(ATTACHMENT_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS, { download: fileName });

  return error || !data?.signedUrl ? null : data.signedUrl;
}

function describeStorageError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes("exceeded the maximum allowed size")) {
    return "That file is larger than WITHRA allows.";
  }

  if (lower.includes("mime type") || lower.includes("content type")) {
    return "That file type is not supported.";
  }

  if (
    lower.includes("row-level security") ||
    lower.includes("unauthorized") ||
    lower.includes("new row violates")
  ) {
    return "You do not have permission to upload that file.";
  }

  if (lower.includes("network") || lower.includes("fetch")) {
    return "Upload failed. Check your connection and try again.";
  }

  return message;
}
