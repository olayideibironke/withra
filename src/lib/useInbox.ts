"use client";

/**
 * Conversation list state. Mirrors the mobile hook: RPC-backed, kept current by
 * realtime, with refreshes debounced so a burst of messages costs one query.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { getSupabase } from "./supabase";
import type { AsyncStatus, InboxEntry } from "./types";

const REFRESH_DEBOUNCE_MS = 350;

export function useInbox(userId: string | null) {
  const [entries, setEntries] = useState<InboxEntry[]>([]);
  const [status, setStatus] = useState<AsyncStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const hasEntriesRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const fetchInbox = useCallback(async () => {
    if (!userId || inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;

    const { data, error: rpcError } = await getSupabase().rpc("get_chat_inbox");

    inFlightRef.current = false;

    if (!mountedRef.current) {
      return;
    }

    if (rpcError) {
      // A failed background refresh must not replace a list being read.
      if (!hasEntriesRef.current) {
        setStatus("error");
        setError(rpcError.message);
      }

      return;
    }

    const rows = (data ?? []) as InboxEntry[];

    hasEntriesRef.current = rows.length > 0;
    setEntries(rows);
    setStatus("ready");
    setError(null);
  }, [userId]);

  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      void fetchInbox();
    }, REFRESH_DEBOUNCE_MS);
  }, [fetchInbox]);

  useEffect(() => {
    if (!userId) {
      return;
    }

    // Dispatched on a macrotask rather than called inline, so the resulting state
    // writes land outside the effect's render pass.
    const initialLoad = setTimeout(() => {
      void fetchInbox();
    }, 0);

    /**
     * One channel per user, named by user id, so a remount replaces the
     * subscription instead of stacking a second one.
     */
    const supabase = getSupabase();
    const channel = supabase
      .channel(`inbox:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_attachments" },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      clearTimeout(initialLoad);
      void supabase.removeChannel(channel);
    };
  }, [fetchInbox, scheduleRefresh, userId]);

  const retry = useCallback(() => {
    setStatus("loading");
    setError(null);
    void fetchInbox();
  }, [fetchInbox]);

  /** Clears a badge locally, matching what mark_conversation_read already did. */
  const clearUnread = useCallback((conversationId: string) => {
    setEntries((current) =>
      current.map((entry) =>
        entry.conversation_id === conversationId && entry.unread_count > 0
          ? { ...entry, unread_count: 0 }
          : entry
      )
    );
  }, []);

  return { entries, status, error, retry, clearUnread, refresh: fetchInbox };
}
