"use client";

import {
  useMemo,
  useState,
} from "react";

import type { Message } from "@/lib/types";

import {
  buildWithraAIContext,
  createWithraAIContextPreview,
  createWithraAIProviderRequest,
  getWithraAIPrivacyDisclosure,
  WITHRA_AI_ACTIONS,
  type WithraAIAction,
  type WithraAIContextMode,
  type WithraAIContextPackage,
} from "@/lib/withra-ai";

import {
  runWithraAILocal,
  supportsWithraLocalAI,
  WITHRA_LOCAL_AI_LABEL,
  type WithraAILoadProgress,
} from "@/lib/withra-ai-local";

type Stage =
  | "compose"
  | "review"
  | "run";

export function WithraAIPanel({
  conversationId,
  currentUserId,
  messages,
  onClose,
}: {
  conversationId: string;
  currentUserId: string;
  messages: Message[];
  onClose: () => void;
}) {
  const [
    action,
    setAction,
  ] = useState<WithraAIAction>(
    "ask"
  );

  const [
    instruction,
    setInstruction,
  ] = useState("");

  const [
    contextMode,
    setContextMode,
  ] =
    useState<WithraAIContextMode>(
      "none"
    );

  const [
    recentCount,
    setRecentCount,
  ] = useState(10);

  const [
    stage,
    setStage,
  ] =
    useState<Stage>("compose");

  const [
    contextPackage,
    setContextPackage,
  ] =
    useState<WithraAIContextPackage | null>(
      null
    );

  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );

  const selectedAction =
    useMemo(
      () =>
        WITHRA_AI_ACTIONS.find(
          (item) =>
            item.id === action
        ) ??
        WITHRA_AI_ACTIONS[0],
      [action]
    );

  const prepareReview = () => {
    setError(null);

    try {
      const built =
        buildWithraAIContext({
          conversationId,
          currentUserId,
          action,
          instruction,
          contextMode,
          messages,
          recentMessageCount:
            recentCount,
        });

      setContextPackage(
        built
      );

      setStage("review");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "WITHRA could not prepare the AI request."
      );
    }
  };

  if (
    stage === "review" &&
    contextPackage
  ) {
    return (
      <ReviewPanel
        context={
          contextPackage
        }
        onBack={() =>
          setStage("compose")
        }
        onApprove={() =>
          setStage("run")
        }
        onClose={onClose}
      />
    );
  }

  if (
    stage === "run" &&
    contextPackage
  ) {
    return (
      <RunPanel
        context={
          contextPackage
        }
        onBack={() =>
          setStage("review")
        }
        onStartOver={() => {
          setContextPackage(
            null
          );

          setStage("compose");
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col bg-canvas">
      <PanelHeader
        title="Ask Withra"
        subtitle="Private AI assistance"
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[48rem] flex-col gap-6 px-5 py-6 sm:px-7 lg:px-8">
          <PrivacyCard />

          <section>
            <SectionLabel>
              What would you like
              Withra to do?
            </SectionLabel>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {WITHRA_AI_ACTIONS.map(
                (item) => (
                  <button
                    key={
                      item.id
                    }
                    type="button"
                    onClick={() => {
                      setAction(
                        item.id
                      );

                      setError(
                        null
                      );
                    }}
                    className={`rounded-[1rem] border px-4 py-3 text-left transition ${
                      action ===
                      item.id
                        ? "border-withra-300 bg-withra-50"
                        : "border-ink-100 bg-surface hover:border-ink-200"
                    }`}
                  >
                    <span
                      className={`block text-footnote font-semibold ${
                        action ===
                        item.id
                          ? "text-withra-700"
                          : "text-ink-800"
                      }`}
                    >
                      {
                        item.label
                      }
                    </span>

                    <span className="mt-1 block text-caption leading-relaxed text-ink-400">
                      {
                        item.description
                      }
                    </span>
                  </button>
                )
              )}
            </div>
          </section>

          <section>
            <SectionLabel>
              Your request
            </SectionLabel>

            <p className="mt-1 text-caption text-ink-400">
              {
                selectedAction.description
              }
            </p>

            <textarea
              value={
                instruction
              }
              onChange={(
                event
              ) => {
                setInstruction(
                  event.target.value
                );

                setError(null);
              }}
              rows={5}
              maxLength={4000}
              placeholder={
                action ===
                "draft"
                  ? "For example: Draft a friendly reply confirming Friday works for me."
                  : action ===
                      "rewrite"
                    ? "For example: Rewrite my response so it sounds clearer and more professional."
                    : action ===
                        "summarize"
                      ? "For example: Summarize the decisions we made."
                      : action ===
                          "plan"
                        ? "For example: Turn this discussion into a simple action plan."
                        : "What would you like help with?"
              }
              className="mt-3 min-h-32 w-full resize-y rounded-[1rem] border border-ink-150 bg-surface px-4 py-3 text-callout leading-6 text-ink-900 outline-none transition placeholder:text-ink-300 focus:border-withra-300"
            />

            <div className="mt-1 text-right text-micro text-ink-300">
              {
                instruction.length
              }
              /4000
            </div>
          </section>

          <section>
            <SectionLabel>
              Conversation context
            </SectionLabel>

            <p className="mt-1 text-caption leading-relaxed text-ink-400">
              WITHRA AI cannot
              automatically read
              this conversation.
              You decide what, if
              anything, is shared
              for this request.
            </p>

            <div className="mt-3 flex flex-col gap-2">
              <ContextOption
                checked={
                  contextMode ===
                  "none"
                }
                title="Share no messages"
                description="Only your AI request will be used."
                onClick={() =>
                  setContextMode(
                    "none"
                  )
                }
              />

              <ContextOption
                checked={
                  contextMode ===
                  "recent"
                }
                title="Share recent messages"
                description="Temporarily include a limited number of messages that are already decrypted on this device."
                onClick={() =>
                  setContextMode(
                    "recent"
                  )
                }
              />
            </div>

            {contextMode ===
            "recent" ? (
              <div className="mt-3 rounded-[1rem] border border-ink-100 bg-panel px-4 py-4">
                <p className="text-footnote font-semibold text-ink-700">
                  Number of recent
                  messages
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    5,
                    10,
                    20,
                    40,
                  ].map(
                    (count) => (
                      <button
                        key={
                          count
                        }
                        type="button"
                        onClick={() =>
                          setRecentCount(
                            count
                          )
                        }
                        className={`min-w-12 rounded-full border px-3 py-1.5 text-caption font-semibold transition ${
                          recentCount ===
                          count
                            ? "border-withra-300 bg-withra-50 text-withra-700"
                            : "border-ink-150 bg-surface text-ink-500 hover:border-ink-250"
                        }`}
                      >
                        {
                          count
                        }
                      </button>
                    )
                  )}
                </div>

                <p className="mt-3 text-micro leading-relaxed text-ink-400">
                  Available in this
                  conversation:{" "}
                  {messages.length}{" "}
                  {messages.length ===
                  1
                    ? "message"
                    : "messages"}
                  .
                </p>
              </div>
            ) : null}
          </section>

          <section className="rounded-[1rem] border border-ink-100 bg-surface p-4">
            <div className="flex items-start gap-3">
              <LockBadge />

              <div>
                <p className="text-footnote font-semibold text-ink-800">
                  Your encryption
                  keys stay private
                </p>

                <p className="mt-1 text-caption leading-relaxed text-ink-400">
                  WITHRA AI never
                  receives your
                  conversation key,
                  device private
                  key, identity
                  private key or
                  Supabase session
                  token.
                </p>
              </div>
            </div>
          </section>

          {error ? (
            <ErrorBox
              message={error}
            />
          ) : null}

          <button
            type="button"
            onClick={
              prepareReview
            }
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-withra-500 px-5 text-callout font-semibold text-white transition hover:bg-withra-600"
          >
            Review what Withra
            will receive

            <ArrowRightIcon />
          </button>

          <p className="pb-2 text-center text-micro leading-relaxed text-ink-300">
            Nothing is sent to AI
            by reviewing this
            request.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ==========================================================================
   Review
   ========================================================================== */

function ReviewPanel({
  context,
  onBack,
  onApprove,
  onClose,
}: {
  context: WithraAIContextPackage;
  onBack: () => void;
  onApprove: () => void;
  onClose: () => void;
}) {
  const preview =
    createWithraAIContextPreview(
      context
    );

  const disclosure =
    getWithraAIPrivacyDisclosure(
      context
    );

  const action =
    WITHRA_AI_ACTIONS.find(
      (item) =>
        item.id ===
        context.action
    );

  return (
    <section className="flex h-full min-h-0 flex-col bg-canvas">
      <PanelHeader
        title="Review AI sharing"
        subtitle="Nothing has been processed yet"
        onBack={onBack}
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[48rem] flex-col gap-5 px-5 py-6 sm:px-7 lg:px-8">
          <div className="rounded-[1rem] border border-withra-100 bg-withra-50 p-4">
            <div className="flex items-start gap-3">
              <ShieldIcon />

              <div>
                <p className="text-footnote font-semibold text-withra-800">
                  Review before
                  processing
                </p>

                <p className="mt-1 text-caption leading-relaxed text-ink-500">
                  {disclosure}
                </p>
              </div>
            </div>
          </div>

          <ReviewSection
            title="AI action"
          >
            <p className="text-callout font-medium text-ink-800">
              {action?.label ??
                context.action}
            </p>
          </ReviewSection>

          <ReviewSection
            title="Your request"
          >
            <p className="whitespace-pre-wrap break-words text-callout leading-6 text-ink-800">
              {
                context.instruction
              }
            </p>
          </ReviewSection>

          <ReviewSection
            title="Conversation messages"
            aside={`${context.messageCount} ${
              context.messageCount ===
              1
                ? "message"
                : "messages"
            }`}
          >
            <div className="max-h-[22rem] overflow-y-auto rounded-[0.85rem] bg-panel px-4 py-3">
              <pre className="whitespace-pre-wrap break-words font-sans text-footnote leading-6 text-ink-600">
                {preview}
              </pre>
            </div>
          </ReviewSection>

          <div className="rounded-[1rem] border border-ink-100 bg-surface p-4">
            <p className="text-caption leading-relaxed text-ink-500">
              Approval applies only
              to this single AI
              request. It does not
              create ongoing AI
              access to the
              conversation.
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={onBack}
              className="min-h-12 rounded-full border border-ink-150 bg-surface px-5 text-callout font-semibold text-ink-700 transition hover:bg-ink-50"
            >
              Change context
            </button>

            <button
              type="button"
              onClick={
                onApprove
              }
              className="min-h-12 rounded-full bg-withra-500 px-5 text-callout font-semibold text-white transition hover:bg-withra-600"
            >
              Approve this context
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ==========================================================================
   Local inference
   ========================================================================== */

function RunPanel({
  context,
  onBack,
  onStartOver,
  onClose,
}: {
  context: WithraAIContextPackage;
  onBack: () => void;
  onStartOver: () => void;
  onClose: () => void;
}) {
  const [
    running,
    setRunning,
  ] = useState(false);

  const [
    response,
    setResponse,
  ] = useState<string | null>(
    null
  );

  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );

  const [
    progress,
    setProgress,
  ] =
    useState<WithraAILoadProgress | null>(
      null
    );

  const [
    modelUsed,
    setModelUsed,
  ] = useState<string | null>(
    null
  );

  const supported =
    supportsWithraLocalAI();

  const run = async () => {
    if (
      running ||
      !supported
    ) {
      return;
    }

    setRunning(true);
    setError(null);
    setResponse(null);
    setModelUsed(null);

    setProgress({
      progress: 0,
      text:
        "Preparing Withra Local…",
    });

    try {
      const request =
        createWithraAIProviderRequest(
          context
        );

      const result =
        await runWithraAILocal({
          request,

          onProgress: (
            report
          ) => {
            setProgress(
              report
            );
          },
        });

      setResponse(
        result.text
      );

      setModelUsed(
        result.model
      );

      setProgress({
        progress: 1,
        text:
          "Withra Local is ready.",
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "WITHRA AI could not generate a response."
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-canvas">
      <PanelHeader
        title="Ask Withra"
        subtitle={
          response
            ? "Local AI response"
            : "Context approved"
        }
        onBack={
          response ||
          running
            ? undefined
            : onBack
        }
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[48rem] flex-col gap-5 px-5 py-6 sm:px-7 lg:px-8">
          <LocalAIStatus
            supported={
              supported
            }
            messageCount={
              context.messageCount
            }
          />

          {!supported ? (
            <ErrorBox message="This browser or device does not expose WebGPU, so Withra Local cannot run here yet." />
          ) : null}

          {running ||
          progress ? (
            <ProgressCard
              running={
                running
              }
              progress={
                progress
              }
            />
          ) : null}

          {error ? (
            <ErrorBox
              message={error}
            />
          ) : null}

          {response ? (
            <AIResponse
              response={
                response
              }
              model={
                modelUsed
              }
            />
          ) : null}

          {!response ? (
            <button
              type="button"
              disabled={
                running ||
                !supported
              }
              onClick={() =>
                void run()
              }
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-withra-500 px-5 text-callout font-semibold text-white transition hover:bg-withra-600 disabled:cursor-not-allowed disabled:bg-ink-150 disabled:text-ink-300"
            >
              {running ? (
                <>
                  <SpinnerIcon />
                  Withra is
                  preparing…
                </>
              ) : (
                <>
                  <SparkIcon />
                  Run Withra
                  locally
                </>
              )}
            </button>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  void run()
                }
                disabled={
                  running
                }
                className="min-h-11 rounded-full border border-ink-150 bg-surface px-5 text-footnote font-semibold text-ink-700 transition hover:bg-ink-50 disabled:opacity-50"
              >
                Generate again
              </button>

              <button
                type="button"
                onClick={
                  onStartOver
                }
                className="min-h-11 rounded-full bg-withra-500 px-5 text-footnote font-semibold text-white transition hover:bg-withra-600"
              >
                New request
              </button>
            </div>
          )}

          <p className="pb-3 text-center text-micro leading-relaxed text-ink-300">
            WITHRA does not
            automatically send AI
            responses into your
            conversation.
          </p>
        </div>
      </div>
    </section>
  );
}

function LocalAIStatus({
  supported,
  messageCount,
}: {
  supported: boolean;
  messageCount: number;
}) {
  return (
    <div className="rounded-[1rem] border border-success-100 bg-success-50 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success-100 text-success-700">
          <DeviceIcon />
        </span>

        <div>
          <p className="text-footnote font-semibold text-ink-800">
            {WITHRA_LOCAL_AI_LABEL}
          </p>

          <p className="mt-1 text-caption leading-relaxed text-ink-500">
            {supported
              ? `Your approved request and ${messageCount} ${
                  messageCount ===
                  1
                    ? "message"
                    : "messages"
                } will be processed by the AI model in this browser.`
              : "Local AI requires WebGPU support on this browser and device."}
          </p>

          <p className="mt-2 text-micro leading-relaxed text-ink-400">
            The model itself may
            need to be downloaded
            to the browser on the
            first run. Your WITHRA
            encryption keys are not
            included in the AI
            request.
          </p>
        </div>
      </div>
    </div>
  );
}

function ProgressCard({
  running,
  progress,
}: {
  running: boolean;
  progress: WithraAILoadProgress | null;
}) {
  const normalized =
    typeof progress?.progress ===
      "number"
      ? Math.max(
          0,
          Math.min(
            1,
            progress.progress
          )
        )
      : null;

  const percentage =
    normalized === null
      ? null
      : Math.round(
          normalized * 100
        );

  return (
    <section className="rounded-[1rem] border border-ink-100 bg-surface p-4">
      <div className="flex items-center gap-3">
        {running ? (
          <span className="text-withra-600">
            <SpinnerIcon />
          </span>
        ) : (
          <span className="text-success-600">
            <CheckIcon />
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-footnote font-semibold text-ink-700">
              {progress?.text ??
                "Preparing local AI…"}
            </p>

            {percentage !==
            null ? (
              <span className="shrink-0 text-micro font-semibold text-ink-400">
                {percentage}%
              </span>
            ) : null}
          </div>

          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-withra-500 transition-[width] duration-300"
              style={{
                width:
                  normalized ===
                  null
                    ? running
                      ? "20%"
                      : "100%"
                    : `${percentage}%`,
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function AIResponse({
  response,
  model,
}: {
  response: string;
  model: string | null;
}) {
  const [
    copied,
    setCopied,
  ] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        response
      );

      setCopied(true);

      window.setTimeout(
        () =>
          setCopied(false),
        1800
      );
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-[1rem] border border-withra-100 bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-withra-100 text-withra-700">
            <SparkIcon />
          </span>

          <div>
            <p className="text-footnote font-semibold text-ink-800">
              Withra
            </p>

            <p className="text-micro text-ink-300">
              Generated locally
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            void copy()
          }
          className="rounded-full border border-ink-100 bg-panel px-3 py-1.5 text-micro font-semibold text-ink-500 transition hover:bg-ink-50 hover:text-ink-800"
        >
          {copied
            ? "Copied"
            : "Copy"}
        </button>
      </div>

      <div className="px-4 py-4">
        <p className="whitespace-pre-wrap break-words text-callout leading-7 text-ink-800">
          {response}
        </p>
      </div>

      {model ? (
        <div className="border-t border-ink-100 px-4 py-2.5">
          <p className="truncate text-micro text-ink-300">
            Local model:{" "}
            {model}
          </p>
        </div>
      ) : null}
    </section>
  );
}

/* ==========================================================================
   Reusable UI
   ========================================================================== */

function PanelHeader({
  title,
  subtitle,
  onBack,
  onClose,
}: {
  title: string;
  subtitle: string;
  onBack?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="relative z-10 shrink-0 border-b border-ink-100 bg-surface">
      <div className="flex min-h-[4.6rem] items-center gap-3 px-4 lg:px-5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-50 hover:text-ink-800"
          >
            <ArrowLeftIcon />
          </button>
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-withra-100 text-withra-700">
            <SparkIcon />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[1rem] font-semibold tracking-[-0.02em] text-ink-900">
            {title}
          </h2>

          <p className="mt-0.5 truncate text-caption text-ink-400">
            {subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Withra AI"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-50 hover:text-ink-800"
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );
}

function PrivacyCard() {
  return (
    <section className="rounded-[1rem] border border-withra-100 bg-withra-50 p-4">
      <div className="flex items-start gap-3">
        <ShieldIcon />

        <div>
          <p className="text-footnote font-semibold text-withra-800">
            AI is off by default
            inside your
            conversation
          </p>

          <p className="mt-1 text-caption leading-relaxed text-ink-500">
            Withra does not
            silently read your
            messages. Conversation
            context is included
            only when you choose it
            for a specific AI
            request.
          </p>
        </div>
      </div>
    </section>
  );
}

function ContextOption({
  checked,
  title,
  description,
  onClick,
}: {
  checked: boolean;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={`flex items-start gap-3 rounded-[1rem] border px-4 py-3 text-left transition ${
        checked
          ? "border-withra-300 bg-withra-50"
          : "border-ink-100 bg-surface hover:border-ink-200"
      }`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
          checked
            ? "border-withra-500"
            : "border-ink-200"
        }`}
      >
        {checked ? (
          <span className="h-2.5 w-2.5 rounded-full bg-withra-500" />
        ) : null}
      </span>

      <span>
        <span className="block text-footnote font-semibold text-ink-800">
          {title}
        </span>

        <span className="mt-1 block text-caption leading-relaxed text-ink-400">
          {description}
        </span>
      </span>
    </button>
  );
}

function ReviewSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[1rem] border border-ink-100 bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-footnote font-semibold text-ink-700">
          {title}
        </h3>

        {aside ? (
          <span className="text-micro text-ink-300">
            {aside}
          </span>
        ) : null}
      </div>

      {children}
    </section>
  );
}

function SectionLabel({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <h3 className="text-callout font-semibold tracking-[-0.01em] text-ink-800">
      {children}
    </h3>
  );
}

function ErrorBox({
  message,
}: {
  message: string;
}) {
  return (
    <div
      role="alert"
      className="rounded-[1rem] border border-danger-100 bg-danger-50 px-4 py-3 text-footnote leading-relaxed text-danger-700"
    >
      {message}
    </div>
  );
}

/* ==========================================================================
   Icons
   ========================================================================== */

function SparkIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.35 4.15a5.5 5.5 0 0 0 3.5 3.5L21 12l-4.15 1.35a5.5 5.5 0 0 0-3.5-3.5L12 21l-1.35-4.15a5.5 5.5 0 0 0-3.5-3.5L3 12l4.15-1.35a5.5 5.5 0 0 0 3.5-3.5L12 3z" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-withra-100 text-withra-700">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3l7 3v5c0 4.6-2.8 8.1-7 10-4.2-1.9-7-5.4-7-10V6l7-3z" />
        <path d="M9.2 12.1l1.8 1.8 3.8-4" />
      </svg>
    </span>
  );
}

function LockBadge() {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-50 text-ink-500">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect
          x="5"
          y="10"
          width="14"
          height="10"
          rx="2"
        />

        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
    </span>
  );
}

function ArrowRightIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

function ArrowLeftIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 12H5" />
      <path d="M11 18l-6-6 6-6" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}

function DeviceIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="5"
        width="16"
        height="11"
        rx="2"
      />
      <path d="M8 20h8" />
      <path d="M12 16v4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12.5l4 4L19 7" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="animate-spin"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2"
        opacity="0.25"
      />

      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}