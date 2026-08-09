/**
 * Presentation helpers. Mirrors mobile/src/lib/format.ts so both clients label
 * timestamps, previews and file sizes identically.
 */

import type { AttachmentKind, InboxEntry } from "./types";

function dayDelta(date: Date, now: Date): number {
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );

  return Math.round(
    (startOfNow.getTime() - startOfDate.getTime()) / 86_400_000
  );
}

export function formatRelativeTimestamp(value: string | null): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const now = new Date();
  const delta = dayDelta(date, now);

  if (delta <= 0) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  if (delta === 1) {
    return "Yesterday";
  }

  if (delta < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatClockTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatDayLabel(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const now = new Date();
  const delta = dayDelta(date, now);

  if (delta <= 0) {
    return "Today";
  }

  if (delta === 1) {
    return "Yesterday";
  }

  if (delta < 7) {
    return date.toLocaleDateString([], { weekday: "long" });
  }

  return date.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function isDifferentDay(a: string, b: string): boolean {
  const first = new Date(a);
  const second = new Date(b);

  return (
    first.getFullYear() !== second.getFullYear() ||
    first.getMonth() !== second.getMonth() ||
    first.getDate() !== second.getDate()
  );
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`;
  }

  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(0)} KB`;
  }

  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}

export function resolveDisplayName(
  displayName: string | null,
  username: string | null
): string {
  return displayName?.trim() || username?.trim() || "WITHRA user";
}

export function describeAttachment(
  kind: AttachmentKind,
  count: number
): string {
  if (count > 1) {
    return `${count} ${kind === "image" ? "photos" : "files"}`;
  }

  return kind === "image" ? "Photo" : "File";
}

export function buildInboxPreview(
  entry: InboxEntry,
  currentUserId: string
): string {
  if (!entry.last_message_id) {
    return "No messages yet";
  }

  const prefix = entry.last_message_sender_id === currentUserId ? "You: " : "";
  const body = entry.last_message_body?.trim();

  if (body) {
    return `${prefix}${body.replace(/\s*\n+\s*/g, " ")}`;
  }

  if (entry.last_message_attachment_kind) {
    return `${prefix}${describeAttachment(
      entry.last_message_attachment_kind,
      entry.last_message_attachment_count
    )}`;
  }

  return `${prefix}Message`;
}

export function truncateFileName(name: string, maxLength = 28): string {
  if (name.length <= maxLength) {
    return name;
  }

  const lastDot = name.lastIndexOf(".");

  if (lastDot <= 0 || name.length - lastDot > 8) {
    return `${name.slice(0, maxLength - 1)}…`;
  }

  const extension = name.slice(lastDot);
  const stem = name.slice(0, lastDot);
  const keep = Math.max(4, maxLength - extension.length - 1);

  return `${stem.slice(0, keep)}…${extension}`;
}

/** Deterministic avatar tint, matching the mobile fallback palette. */
const tints = [
  { bg: "#E6E6FD", fg: "#3B39A8" },
  { bg: "#DCEFE6", fg: "#155F3E" },
  { bg: "#FBE6D6", fg: "#8A4A17" },
  { bg: "#DDE7FA", fg: "#2C4A8A" },
  { bg: "#F3DDF0", fg: "#7A2C6E" },
  { bg: "#DCEEF3", fg: "#175A6B" },
  { bg: "#EAE6D3", fg: "#5E5426" },
];

export function avatarTint(seed: string) {
  let hash = 0;

  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100_000;
  }

  return tints[hash % tints.length];
}

export function avatarInitial(
  displayName: string | null,
  username: string | null
): string {
  const source = displayName?.trim() || username?.trim() || "";
  const first = Array.from(source)[0];

  return first ? first.toUpperCase() : "?";
}
