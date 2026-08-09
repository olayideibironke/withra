"use client";

import { Icon, BrandLockup } from "@/components/Brand";
import { IconButton } from "@/components/ui";

export function HelpPanel({
  onClose,
}: {
  onClose: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center gap-2 border-b border-ink-150 bg-surface px-3 py-2.5">
        <IconButton
          name="arrow-left"
          label="Back to conversations"
          onClick={onClose}
        />

        <h2 className="text-[0.9375rem] font-semibold text-ink-900">
          Help
        </h2>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-slim px-5 py-6">
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <section className="rounded-card border border-ink-150 bg-surface p-6">
            <BrandLockup size={34} />

            <h1 className="mt-5 text-2xl font-semibold tracking-[-0.035em] text-ink-900">
              How can we help?
            </h1>

            <p className="mt-2 text-callout leading-6 text-ink-500">
              WITHRA is currently in private beta. This help center covers the
              essentials while we continue building the product.
            </p>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Getting started
            </h3>

            <HelpCard
              icon="person"
              title="Invite someone"
              body="Open Settings and use your personal invite link. When someone joins through it, WITHRA opens your conversation automatically after they create their profile."
            />

            <HelpCard
              icon="message"
              title="Start a conversation"
              body="Use the compose button at the top of your conversation list to find another WITHRA user by username."
            />

            <HelpCard
              icon="paperclip"
              title="Send a file"
              body="Open a conversation and use the attachment control beside the message field."
            />
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Account
            </h3>

            <HelpCard
              icon="person"
              title="Change your profile"
              body="Open Profile from the bottom-left menu to change your photo, display name, or username."
            />

            <HelpCard
              icon="warning"
              title="Username already taken"
              body="WITHRA usernames are unique. If someone already owns a username, choose another one."
            />
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
              Privacy
            </h3>

            <HelpCard
              icon="message"
              title="Who can read a conversation?"
              body="Only members of that conversation can access its messages and files through the application. WITHRA currently does not use end-to-end encryption."
            />

            <HelpCard
              icon="warning"
              title="AI and conversations"
              body="AI does not silently read or participate in your conversations. If AI capabilities are added later, they will require deliberate user action."
            />
          </section>

          <section className="rounded-card border border-ink-150 bg-surface p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-withra-100 text-withra-700">
                <Icon
                  name="warning"
                  size={18}
                />
              </div>

              <div>
                <h3 className="text-callout font-semibold text-ink-900">
                  Need more help?
                </h3>

                <p className="mt-1 text-footnote leading-relaxed text-ink-500">
                  WITHRA is still in private beta. A dedicated support and
                  feedback system will be added as the beta grows.
                </p>
              </div>
            </div>
          </section>

          <p className="pb-4 text-center text-caption text-ink-300">
            withra.us
          </p>
        </div>
      </div>
    </div>
  );
}

function HelpCard({
  icon,
  title,
  body,
}: {
  icon:
    | "person"
    | "message"
    | "paperclip"
    | "warning";
  title: string;
  body: string;
}) {
  return (
    <section className="rounded-card border border-ink-150 bg-surface p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-50 text-ink-600">
          <Icon
            name={icon}
            size={17}
          />
        </div>

        <div className="min-w-0">
          <h4 className="text-footnote font-semibold text-ink-900">
            {title}
          </h4>

          <p className="mt-1 text-caption leading-relaxed text-ink-500">
            {body}
          </p>
        </div>
      </div>
    </section>
  );
}