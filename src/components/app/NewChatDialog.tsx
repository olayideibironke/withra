"use client";

/**
 * Find a person and open a conversation with them.
 *
 * A dialog rather than a pane: starting a conversation is a task you complete and
 * back out of, and it should not displace the conversation being read.
 */

import { useRef, useState } from "react";

import { Icon } from "@/components/Brand";
import { Avatar, Banner, Dialog, Spinner, TextField } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import type { PublicProfile } from "@/lib/types";
import { sanitiseUsernameInput } from "@/lib/username";

const MINIMUM_QUERY_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 320;
const RESULT_LIMIT = 20;

export function NewChatDialog({
  open,
  onClose,
  currentUserId,
  onOpened,
}: {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  onOpened: (conversationId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingFor, setOpeningFor] = useState<string | null>(null);

  /** Discards responses for queries the user has already typed past. */
  const searchRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleChange = (raw: string) => {
    const next = sanitiseUsernameInput(raw);

    setQuery(next);
    setError(null);

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    if (next.length < MINIMUM_QUERY_LENGTH) {
      setResults([]);
      setSearching(false);
      setSearched(false);
      return;
    }

    setSearching(true);

    const searchId = searchRef.current + 1;
    searchRef.current = searchId;

    timerRef.current = setTimeout(async () => {
      const { data, error: searchError } = await getSupabase()
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .neq("id", currentUserId)
        .not("username", "is", null)
        // Tombstoned accounts lose their username so are already excluded; this
        // makes the intent explicit.
        .is("deleted_at", null)
        .ilike("username", `${next}%`)
        .order("username", { ascending: true })
        .limit(RESULT_LIMIT);

      if (searchRef.current !== searchId) {
        return;
      }

      setSearching(false);
      setSearched(true);

      if (searchError) {
        setResults([]);
        setError(`Search failed: ${searchError.message}`);
        return;
      }

      setResults(
        (data ?? []).filter(
          (row): row is PublicProfile => typeof row.username === "string"
        )
      );
    }, SEARCH_DEBOUNCE_MS);
  };

  const openConversation = async (person: PublicProfile) => {
    if (openingFor) {
      return;
    }

    setOpeningFor(person.id);
    setError(null);

    // Idempotent on a deterministic direct_key, so selecting an existing contact
    // reopens that conversation rather than creating a second one.
    const { data, error: rpcError } = await getSupabase().rpc(
      "start_direct_conversation",
      { other_user_id: person.id }
    );

    setOpeningFor(null);

    if (rpcError || typeof data !== "string") {
      setError(rpcError?.message ?? "WITHRA could not open that conversation.");
      return;
    }

    setQuery("");
    setResults([]);
    setSearched(false);
    onOpened(data);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New conversation"
      description="Search for someone by their WITHRA username."
    >
      {error ? <Banner tone="error" message={error} /> : null}

      <TextField
        label="Username"
        value={query}
        onChange={(event) => handleChange(event.target.value)}
        prefix="@"
        placeholder="username"
        autoCapitalize="none"
        autoComplete="off"
        autoFocus
        trailing={searching ? <Spinner /> : null}
      />

      <div className="min-h-32">
        {query.length < MINIMUM_QUERY_LENGTH ? (
          <p className="px-1 py-6 text-center text-footnote text-ink-400">
            Type at least {MINIMUM_QUERY_LENGTH} characters to search.
          </p>
        ) : searched && !searching && results.length === 0 ? (
          <p className="px-1 py-6 text-center text-footnote text-ink-400">
            No one found for @{query}. Check the spelling, or ask them for their
            exact username.
          </p>
        ) : (
          <ul className="max-h-72 overflow-y-auto scrollbar-slim">
            {results.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => openConversation(person)}
                  disabled={openingFor !== null}
                  aria-label={`${
                    person.display_name?.trim() || person.username
                  }, @${person.username}. Open a conversation`}
                  className="flex w-full items-center gap-3 rounded-field px-2 py-2.5 text-left transition-colors hover:bg-ink-50 disabled:opacity-50"
                >
                  <Avatar
                    size="md"
                    uri={person.avatar_url}
                    displayName={person.display_name}
                    username={person.username}
                    seed={person.id}
                  />

                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-footnote font-medium text-ink-900">
                      {person.display_name?.trim() || person.username}
                    </span>

                    <span className="truncate text-caption text-ink-400">
                      @{person.username}
                    </span>
                  </span>

                  {openingFor === person.id ? (
                    <Spinner className="text-violet-500" />
                  ) : (
                    <Icon
                      name="chevron-right"
                      size={17}
                      className="text-ink-300"
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
