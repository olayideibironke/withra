"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import { Icon } from "@/components/Brand";
import { getSupabase } from "@/lib/supabase";

type InviteStatus =
  | "loading"
  | "ready"
  | "error";

export function ShareInviteCard() {
  const [status, setStatus] = useState<InviteStatus>("loading");
  const [inviteUrl, setInviteUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadInvite = useCallback(async () => {
    setStatus("loading");
    setError(null);

    const supabase = getSupabase();

    const { data, error: rpcError } = await supabase.rpc(
      "get_my_withra_invite"
    );

    if (rpcError) {
      setStatus("error");
      setError(
        rpcError.message ||
          "WITHRA could not create your invite link."
      );
      return;
    }

    if (typeof data !== "string" || data.trim().length === 0) {
      setStatus("error");
      setError("WITHRA did not return a valid invite link.");
      return;
    }

    const origin = window.location.origin.replace(/\/$/, "");

    setInviteUrl(
      `${origin}/invite/${encodeURIComponent(data.trim())}`
    );

    setStatus("ready");
  }, []);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  const copyInvite = async () => {
    if (!inviteUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);

      setCopied(true);

      window.setTimeout(() => {
        setCopied(false);
      }, 1800);
    } catch {
      setError(
        "WITHRA could not copy the link automatically. You can select and copy it below."
      );
    }
  };

  const shareInvite = async () => {
    if (!inviteUrl) {
      return;
    }

    if (!navigator.share) {
      await copyInvite();
      return;
    }

    try {
      await navigator.share({
        title: "Join me on WITHRA",
        text: "Join me on WITHRA and message me directly.",
        url: inviteUrl,
      });
    } catch (shareError) {
      /**
       * AbortError normally means the user simply closed the share sheet.
       * That is not an application error.
       */
      if (
        shareError instanceof DOMException &&
        shareError.name === "AbortError"
      ) {
        return;
      }

      setError("WITHRA could not open the share menu.");
    }
  };

  if (status === "loading") {
    return (
      <section className="rounded-[1.25rem] border border-ink-100 bg-panel p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-withra-100 text-withra-700">
            <Icon
              name="person"
              size={18}
            />
          </div>

          <div>
            <h3 className="text-callout font-semibold text-ink-900">
              Invite someone
            </h3>

            <p className="mt-0.5 text-footnote text-ink-400">
              Preparing your personal WITHRA link…
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="rounded-[1.25rem] border border-danger-100 bg-danger-50 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-100 text-danger-600">
            <Icon
              name="warning"
              size={18}
            />
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-callout font-semibold text-ink-900">
              Invite link unavailable
            </h3>

            <p className="mt-1 text-footnote leading-relaxed text-ink-500">
              {error ??
                "WITHRA could not prepare your invite link."}
            </p>

            <button
              type="button"
              onClick={() => void loadInvite()}
              className="mt-3 text-footnote font-semibold text-withra-600 hover:text-withra-700"
            >
              Try again
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-[1.25rem] border border-ink-100 bg-panel p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-withra-100 text-withra-700">
          <Icon
            name="person"
            size={18}
          />
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-callout font-semibold text-ink-900">
            Invite someone to WITHRA
          </h3>

          <p className="mt-1 max-w-md text-footnote leading-relaxed text-ink-500">
            Send this link to someone. After they create their
            profile, your conversation opens automatically so they
            can reply to you immediately.
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-[0.9rem] border border-ink-150 bg-surface px-3 py-2.5">
        <input
          type="text"
          value={inviteUrl}
          readOnly
          aria-label="Your WITHRA invite link"
          onFocus={(event) => event.currentTarget.select()}
          className="w-full bg-transparent text-footnote text-ink-600 outline-none"
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-2 text-micro leading-relaxed text-danger-600"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void shareInvite()}
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-withra-500 px-4 text-footnote font-semibold text-white transition hover:bg-withra-600"
        >
          <Icon
            name="arrow-up"
            size={15}
          />

          Share invite
        </button>

        <button
          type="button"
          onClick={() => void copyInvite()}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-ink-150 bg-surface px-4 text-footnote font-semibold text-ink-700 transition hover:bg-ink-50"
        >
          <Icon
            name={copied ? "check" : "document"}
            size={15}
          />

          {copied ? "Copied" : "Copy link"}
        </button>
      </div>

      <p className="mt-3 text-micro leading-relaxed text-ink-300">
        Your invite does not reveal your account ID. You can share
        the same personal link with more than one person.
      </p>
    </section>
  );
}