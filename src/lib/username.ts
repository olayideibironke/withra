/**
 * Username rules. Mirrors mobile/src/lib/username.ts and the CHECK constraints on
 * public.profiles (migration 001). Uniqueness is decided by the case-insensitive
 * unique index, so the database — not this module — is the authority.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 24;

export const USERNAME_HINT =
  "3–24 characters. Lowercase letters, numbers, and underscores.";

export function sanitiseUsernameInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, USERNAME_MAX_LENGTH);
}

export function validateUsername(value: string): string | null {
  if (value.length === 0) {
    return "Choose a username.";
  }

  if (value.length < USERNAME_MIN_LENGTH) {
    return `Usernames need at least ${USERNAME_MIN_LENGTH} characters.`;
  }

  if (value.length > USERNAME_MAX_LENGTH) {
    return `Usernames can be up to ${USERNAME_MAX_LENGTH} characters.`;
  }

  if (!/^[a-z0-9_]+$/.test(value)) {
    return "Use only lowercase letters, numbers, and underscores.";
  }

  if (/^_+$/.test(value)) {
    return "Usernames need at least one letter or number.";
  }

  return null;
}

/**
 * Recognises the unique violation from profiles_username_unique_idx. The check is
 * defensive about the shape because PostgREST has surfaced 23505 inconsistently,
 * and a claim race must produce clear copy rather than a raw database error.
 */
export function isUsernameTakenError(error: {
  code?: string;
  message?: string;
}): boolean {
  if (error.code === "23505") {
    return true;
  }

  const message = error.message?.toLowerCase() ?? "";

  return (
    message.includes("duplicate key") ||
    message.includes("profiles_username_unique_idx")
  );
}
