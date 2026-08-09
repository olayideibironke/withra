/**
 * withra.us — the public site.
 *
 * Server-rendered, no client JavaScript beyond the nav's mobile menu.
 *
 * Copy discipline applied throughout: no user counts, no testimonials, no press,
 * no awards, no statistics, and no encryption claim. Everything stated here is
 * something the product actually does today. Where a capability is planned but
 * not built — shared AI in a conversation — it is described as planned.
 */

import Link from "next/link";

import { Icon, type IconName } from "@/components/Brand";
import { ProductPreview } from "@/components/marketing/ProductPreview";
import { SiteFooter, SiteHeader } from "@/components/marketing/SiteChrome";

export default function HomePage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only-focusable absolute left-4 top-4 z-[60] rounded-field bg-violet-500 px-4 py-2 text-callout font-semibold text-white"
      >
        Skip to content
      </a>

      <SiteHeader />

      <main id="main">
        <Hero />
        <Capabilities />
        <HowItWorks />
        <Privacy />
        <AiSection />
        <ClosingCta />
      </main>

      <SiteFooter />
    </>
  );
}

function Hero() {
  return (
    <section className="border-b border-ink-100">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16 lg:py-28">
        <div>
          <p className="text-caption font-semibold uppercase tracking-[0.14em] text-violet-500">
            Private beta
          </p>

          <h1 className="mt-4 text-[2.25rem] leading-[1.1] text-ink-900 sm:text-5xl lg:text-[3.25rem]">
            Conversation, with intelligence when you want it.
          </h1>

          <p className="mt-5 max-w-lg text-lg leading-relaxed text-ink-500">
            WITHRA is a messenger built for real conversations between people.
            Messages, photos and files, delivered the moment you send them.
            Nothing joins a conversation that you did not put there.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/app"
              className="rounded-field bg-violet-500 px-5 py-3 text-[0.9375rem] font-semibold text-white transition-colors hover:bg-violet-600"
            >
              Open WITHRA
            </Link>

            <a
              href="#how-it-works"
              className="rounded-field border border-ink-150 bg-surface px-5 py-3 text-[0.9375rem] font-semibold text-ink-700 transition-colors hover:bg-ink-50"
            >
              How it works
            </a>
          </div>

          <p className="mt-5 text-footnote text-ink-400">
            Works in your browser. Free while WITHRA is in private beta.
          </p>
        </div>

        <ProductPreview />
      </div>
    </section>
  );
}

const capabilities: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "message",
    title: "Messages that arrive instantly",
    body: "Conversations update live on every device you are signed in on. No refreshing, no waiting to see a reply.",
  },
  {
    icon: "image",
    title: "Photos and files",
    body: "Send images, PDFs and everyday documents up to 20 MB. Only the people in the conversation can open them.",
  },
  {
    icon: "person",
    title: "A username, not a phone number",
    body: "People find you by the username you choose. Your phone number and contact list stay out of it.",
  },
];

function Capabilities() {
  return (
    <section className="border-b border-ink-100 bg-surface">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="grid gap-10 sm:grid-cols-3 sm:gap-8">
          {capabilities.map((item) => (
            <div key={item.title}>
              <span className="grid size-11 place-items-center rounded-field bg-violet-50 text-violet-500">
                <Icon name={item.icon} size={21} />
              </span>

              <h2 className="mt-4 text-[1.0625rem] text-ink-900">
                {item.title}
              </h2>

              <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-500">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const steps = [
  {
    title: "Create your account",
    body: "An email address and a password. Then choose the username people will use to find you.",
  },
  {
    title: "Find someone",
    body: "Search by username and open a conversation. There is one conversation per pair of people, so you always return to the same thread.",
  },
  {
    title: "Start talking",
    body: "Type, attach a photo or a document, and send. Your message appears on their device as it is delivered.",
  },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 border-b border-ink-100">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="max-w-xl">
          <h2 className="text-[1.75rem] text-ink-900 sm:text-[2rem]">
            How it works
          </h2>

          <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-500">
            Three steps, and none of them involve uploading your contacts.
          </p>
        </div>

        <ol className="mt-10 grid gap-8 sm:grid-cols-3 sm:gap-6">
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="rounded-card border border-ink-100 bg-surface p-6"
            >
              <span className="grid size-8 place-items-center rounded-full bg-ink-900 text-caption font-semibold text-white">
                {index + 1}
              </span>

              <h3 className="mt-4 text-[1.0625rem] text-ink-900">
                {step.title}
              </h3>

              <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-500">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/**
 * Privacy, stated accurately.
 *
 * The mechanism is per-request authorisation in the database, which is real and
 * worth explaining. It is not end-to-end encryption, and the section says so
 * outright rather than leaving a lock icon to imply otherwise.
 */
function Privacy() {
  return (
    <section
      id="privacy"
      className="scroll-mt-20 border-b border-ink-100 bg-surface"
    >
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="text-[1.75rem] text-ink-900 sm:text-[2rem]">
            Private, described precisely
          </h2>

          <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink-500">
            Every conversation is readable only by the people in it. That is
            enforced on each individual request by the database itself, not by
            application code that could be bypassed — and it applies to messages
            and to attached files equally. Files are stored privately and served
            through links that expire.
          </p>

          <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink-500">
            We also do not use your conversations to train anything, and we do
            not sell them.
          </p>
        </div>

        <div className="rounded-card border border-ink-150 bg-canvas p-6">
          <h3 className="text-[0.9375rem] font-semibold text-ink-900">
            What WITHRA does not claim
          </h3>

          <ul className="mt-4 space-y-4">
            <li className="text-[0.9375rem] leading-relaxed text-ink-500">
              <span className="font-medium text-ink-800">
                WITHRA is not end-to-end encrypted.
              </span>{" "}
              Messages are encrypted in transit and at rest, but they are not
              encrypted such that only you and the recipient hold the keys. We
              will not describe the product as end-to-end encrypted until it
              genuinely is.
            </li>

            <li className="text-[0.9375rem] leading-relaxed text-ink-500">
              <span className="font-medium text-ink-800">
                We do not claim zero knowledge.
              </span>{" "}
              A messenger that says nobody can read your messages should be able
              to prove it. WITHRA cannot yet, so it does not say it.
            </li>
          </ul>

          <p className="mt-5 border-t border-ink-100 pt-4 text-footnote leading-relaxed text-ink-400">
            If any of this changes, this page changes with it.
          </p>
        </div>
      </div>
    </section>
  );
}

function AiSection() {
  return (
    <section id="ai" className="scroll-mt-20 border-b border-ink-100">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <h2 className="text-[1.75rem] text-ink-900 sm:text-[2rem]">
            About the AI part
          </h2>

          <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink-500">
            WITHRA is not an AI chatbot, and there is no assistant reading over
            your shoulder. Today, no AI touches your conversations at all.
          </p>

          <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink-500">
            The name points at where this is going. We think there is real value
            in intelligence that a group can call on deliberately — something you
            invite into a conversation, that everyone can see is present, and
            that you can remove. That is a feature we intend to build, with
            consent at the centre of it. It does not exist yet, and we would
            rather say so than imply otherwise.
          </p>
        </div>
      </div>
    </section>
  );
}

function ClosingCta() {
  return (
    <section className="bg-surface">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="rounded-card bg-ink-900 px-6 py-12 text-center sm:px-12 sm:py-16">
          <h2 className="mx-auto max-w-lg text-[1.75rem] text-white sm:text-[2rem]">
            Start a conversation.
          </h2>

          <p className="mx-auto mt-4 max-w-md text-[0.9375rem] leading-relaxed text-ink-300">
            WITHRA is in private beta. Create an account and bring someone with
            you — a messenger is not much use alone.
          </p>

          <Link
            href="/app"
            className="mt-8 inline-block rounded-field bg-white px-6 py-3 text-[0.9375rem] font-semibold text-ink-900 transition-opacity hover:opacity-90"
          >
            Open WITHRA
          </Link>
        </div>
      </div>
    </section>
  );
}
