"use client";

/**
 * Attachment presentation.
 *
 * Private attachments are fetched through short-lived signed URLs, minted on
 * demand. Signing only succeeds for conversation members, so this component is
 * also where an unauthorised read fails closed: it renders an "unavailable"
 * state rather than a broken image.
 */

import { useEffect, useState } from "react";

import { Icon } from "@/components/Brand";
import { Spinner } from "@/components/ui";
import { formatFileSize, truncateFileName } from "@/lib/format";
import {
  createAttachmentDownloadUrl,
  createAttachmentUrl,
} from "@/lib/storage";
import type { MessageAttachment, PendingAttachment } from "@/lib/types";

const IMAGE_MAX_WIDTH = 320;
const IMAGE_MAX_HEIGHT = 380;

/**
 * Fits an image inside the bubble, preserving aspect ratio. Using the dimensions
 * stored at upload time reserves the space before the bytes arrive, so the
 * message list does not reflow as photos load.
 */
function fit(width: number | null, height: number | null) {
  if (!width || !height) {
    return { width: IMAGE_MAX_WIDTH, height: 220 };
  }

  const scale = Math.min(
    IMAGE_MAX_WIDTH / width,
    IMAGE_MAX_HEIGHT / height,
    1
  );

  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

export function AttachmentView({
  attachment,
  mine,
}: {
  attachment: MessageAttachment;
  mine: boolean;
}) {
  return attachment.kind === "image" ? (
    <ImageAttachment attachment={attachment} />
  ) : (
    <FileAttachment attachment={attachment} mine={mine} />
  );
}

function ImageAttachment({ attachment }: { attachment: MessageAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const size = fit(attachment.width, attachment.height);

  useEffect(() => {
    let active = true;

    createAttachmentUrl(attachment.storage_path)
      .then((signed) => {
        if (!active) {
          return;
        }

        if (signed) {
          setUrl(signed);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });

    return () => {
      active = false;
    };
  }, [attachment.storage_path, attempt]);

  if (failed) {
    return (
      <button
        type="button"
        onClick={() => {
          setFailed(false);
          setUrl(null);
          setAttempt((current) => current + 1);
        }}
        className="flex items-center gap-2 rounded-field border border-dashed border-ink-200 bg-sunken px-3 py-2.5 text-caption text-ink-400"
      >
        <Icon name="warning" size={16} />
        This photo is unavailable. Try again.
      </button>
    );
  }

  return (
    <span
      style={{ width: size.width, height: size.height }}
      className="relative block overflow-hidden rounded-field bg-sunken"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed, expiring Storage URL; the optimiser cannot cache or proxy it usefully.
        <img
          src={url}
          alt={`Photo, ${attachment.file_name}`}
          width={size.width}
          height={size.height}
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <span className="grid size-full place-items-center text-ink-300">
          <Spinner />
        </span>
      )}
    </span>
  );
}

/**
 * A document. Downloading mints a signed URL with a Content-Disposition set to
 * the original filename, so the user does not receive a file named after a uuid.
 */
function FileAttachment({
  attachment,
  mine,
}: {
  attachment: MessageAttachment;
  mine: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = async () => {
    if (busy) {
      return;
    }

    setBusy(true);
    setFailed(false);

    const url = await createAttachmentDownloadUrl(
      attachment.storage_path,
      attachment.file_name
    );

    setBusy(false);

    if (!url) {
      setFailed(true);
      return;
    }

    // `noopener` so the opened context cannot reach back into the app.
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        onClick={open}
        aria-busy={busy}
        aria-label={`${attachment.file_name}, ${formatFileSize(
          attachment.byte_size
        )}. Download`}
        className={`flex min-w-56 max-w-72 items-center gap-3 rounded-field p-2 pr-3 text-left transition-opacity hover:opacity-85 ${
          mine ? "bg-white/15" : "bg-sunken"
        }`}
      >
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-lg ${
            mine ? "bg-white/20 text-white" : "bg-violet-50 text-violet-500"
          }`}
        >
          {busy ? <Spinner /> : <Icon name="document" size={19} />}
        </span>

        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={`truncate text-footnote font-medium ${
              mine ? "text-white" : "text-ink-900"
            }`}
          >
            {truncateFileName(attachment.file_name)}
          </span>

          <span
            className={`text-micro ${mine ? "text-white/70" : "text-ink-400"}`}
          >
            {formatFileSize(attachment.byte_size)}
          </span>
        </span>

        <Icon
          name="download"
          size={17}
          className={mine ? "text-white/70" : "text-ink-300"}
        />
      </button>

      {failed ? (
        <span className="px-1 text-micro text-danger-600" role="alert">
          That file could not be opened. Try again.
        </span>
      ) : null}
    </span>
  );
}

/** The composer's pre-send preview, rendered from a local object URL. */
export function PendingAttachmentView({
  attachment,
  onRemove,
}: {
  attachment: PendingAttachment;
  onRemove?: () => void;
}) {
  return (
    <span className="relative inline-block">
      {attachment.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL for an unsent file.
        <img
          src={attachment.preview_url}
          alt={`Selected photo, ${attachment.file_name}`}
          className="size-20 rounded-field object-cover"
        />
      ) : (
        <span className="flex min-w-48 items-center gap-2.5 rounded-field border border-ink-150 bg-surface p-2 pr-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-500">
            <Icon name="document" size={18} />
          </span>

          <span className="flex min-w-0 flex-col">
            <span className="truncate text-footnote font-medium text-ink-900">
              {truncateFileName(attachment.file_name, 22)}
            </span>

            <span className="text-micro text-ink-400">
              {formatFileSize(attachment.byte_size)}
            </span>
          </span>
        </span>
      )}

      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${attachment.file_name}`}
          className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-ink-700 text-white hover:bg-ink-900"
        >
          <Icon name="close" size={13} />
        </button>
      ) : null}
    </span>
  );
}
