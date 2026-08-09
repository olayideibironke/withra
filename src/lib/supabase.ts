/**
 * Supabase browser client.
 *
 * The messenger is a client-rendered application authenticated in the browser,
 * using the same publishable key and the same row-level security as the mobile
 * app. Access control lives in the database, not in this layer, so there is no
 * server-side session to keep in sync and no privileged key anywhere in the
 * bundle.
 *
 * The marketing pages are server-rendered and never touch this module.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Created lazily on first use.
 *
 * A module-level client would be constructed during prerendering of the
 * marketing pages, where the env vars may legitimately be absent, and would
 * throw at build time. Deferring means only the messenger requires them.
 */
let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) {
    return client;
  }

  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error(
      "WITHRA is missing its Supabase configuration. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
    );
  }

  client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // No OAuth redirect flow is used, so there is no fragment to parse. This
      // also stops the client from rewriting the URL on load.
      detectSessionInUrl: false,
    },
  });

  return client;
}

/** True when the messenger has the configuration it needs to run. */
export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabasePublishableKey);
}
