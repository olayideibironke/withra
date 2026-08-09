import { redirect } from "next/navigation";

/**
 * WITHRA personal invite entry point.
 *
 * Shared links use:
 *
 *   https://withra.us/invite/<opaque-token>
 *
 * The invite token survives the authentication/profile onboarding flow.
 * Once the recipient has a complete WITHRA profile, the authenticated app
 * consumes the invite and opens the inviter's direct conversation.
 */
export default async function InvitePage({
  params,
}: {
  params: Promise<{
    token: string;
  }>;
}) {
  const { token } = await params;

  const cleanToken = token.trim();

  if (!cleanToken) {
    redirect("/app");
  }

  redirect(`/app?invite=${encodeURIComponent(cleanToken)}`);
}