/**
 * Account deletion client.
 *
 * Calls the `delete-account` Edge Function, which takes no arguments: it resolves
 * the account from the caller's verified access token. That is the point — a
 * client able to name a target user id would be a client able to attempt deleting
 * someone else's account.
 */

import { getSupabase } from "./supabase";

type DeleteResult = { ok: true } | { ok: false; error: string };

export async function deleteOwnAccount(): Promise<DeleteResult> {
  const supabase = getSupabase();

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return {
      ok: false,
      error: "Your session has expired. Sign in again to delete your account.",
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke<{
      deleted?: boolean;
      error?: string;
    }>("delete-account", { method: "POST" });

    if (error) {
      return { ok: false, error: describeFunctionError(error.message) };
    }

    if (!data?.deleted) {
      return {
        ok: false,
        error:
          data?.error ??
          "WITHRA could not complete the deletion. Please try again.",
      };
    }

    return { ok: true };
  } catch (caught) {
    return {
      ok: false,
      error:
        caught instanceof Error
          ? caught.message
          : "WITHRA could not reach the deletion service.",
    };
  }
}

function describeFunctionError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes("not found") || lower.includes("404")) {
    return "The account deletion service is not available. The delete-account function may not be deployed yet.";
  }

  if (lower.includes("network") || lower.includes("failed to fetch")) {
    return "WITHRA could not reach the deletion service. Check your connection and try again.";
  }

  if (lower.includes("401") || lower.includes("unauthorized")) {
    return "Your session could not be verified. Sign in again and retry.";
  }

  return message;
}
