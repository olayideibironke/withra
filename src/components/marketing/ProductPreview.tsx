/**
 * Product presentation for the marketing hero.
 *
 * A rendering of the actual interface — the same tokens, spacing and bubble
 * treatment the messenger uses — rather than a screenshot that would go stale,
 * or an invented conversation presented as a real one. The sample exchange is
 * plainly illustrative: it is labelled as an interface preview, and it does not
 * claim to be anyone's messages.
 */

import { Icon } from "@/components/Brand";

const preview = [
  { from: "them", body: "Did you get the floor plans through?" },
  { from: "me", body: "Just landed. Looking at them now." },
  { from: "me", kind: "file", name: "site-notes.pdf", size: "248 KB" },
  { from: "them", body: "Perfect — that's the version with the revisions." },
] as const;

export function ProductPreview() {
  return (
    <div
      // Decorative: the surrounding copy already says what the product does, and
      // a screen reader gains nothing from a fake transcript.
      aria-hidden="true"
      className="relative mx-auto w-full max-w-[340px] select-none"
    >
      <div className="overflow-hidden rounded-[1.75rem] border border-ink-150 bg-surface shadow-[0_24px_60px_-24px_rgba(20,20,26,0.22)]">
        {/* Chat header */}
        <div className="flex items-center gap-2.5 border-b border-ink-100 px-4 py-3">
          <Icon name="arrow-left" size={19} className="text-ink-500" />

          <span className="grid size-8 place-items-center rounded-full bg-violet-100 text-[0.8125rem] font-semibold text-violet-700">
            J
          </span>

          <span className="flex flex-col leading-tight">
            <span className="text-footnote font-semibold text-ink-900">
              Jordan Reyes
            </span>
            <span className="text-[0.6875rem] text-ink-400">@jordan</span>
          </span>
        </div>

        {/* Messages */}
        <div className="flex flex-col gap-1.5 bg-canvas px-3 py-4">
          {preview.map((message, index) => {
            const mine = message.from === "me";

            return (
              <div
                key={index}
                className={`flex ${mine ? "justify-end" : "justify-start"}`}
              >
                {"kind" in message ? (
                  <span className="flex max-w-[85%] items-center gap-2.5 rounded-2xl rounded-br-md bg-violet-500 p-2 pr-3">
                    <span className="grid size-9 place-items-center rounded-lg bg-white/20 text-white">
                      <Icon name="document" size={17} />
                    </span>

                    <span className="flex flex-col leading-tight">
                      <span className="text-footnote font-medium text-white">
                        {message.name}
                      </span>
                      <span className="text-[0.6875rem] text-white/70">
                        {message.size}
                      </span>
                    </span>
                  </span>
                ) : (
                  <span
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-footnote leading-snug ${
                      mine
                        ? "rounded-br-md bg-violet-500 text-white"
                        : "rounded-bl-md border border-ink-150 bg-surface text-ink-800"
                    }`}
                  >
                    {message.body}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Composer */}
        <div className="flex items-center gap-2 border-t border-ink-100 px-3 py-2.5">
          <Icon name="paperclip" size={19} className="text-ink-400" />

          <span className="flex-1 rounded-full bg-sunken px-3.5 py-2 text-footnote text-ink-300">
            Message Jordan
          </span>

          <span className="grid size-9 place-items-center rounded-xl bg-violet-500 text-white">
            <Icon name="arrow-up" size={18} />
          </span>
        </div>
      </div>

      <p className="mt-3 text-center text-[0.6875rem] text-ink-300">
        Interface preview
      </p>
    </div>
  );
}
