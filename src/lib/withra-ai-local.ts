/**
 * WITHRA browser-native AI.
 *
 * Primary inference path:
 *
 *   Chrome LanguageModel Prompt API
 *
 * The browser owns and runs the local model. WITHRA does not download,
 * bundle, host, or operate a per-prompt model server on this path.
 *
 * PRIVACY CONTRACT
 * ----------------
 *
 * This module receives ONLY a WithraAIProviderRequest created from context
 * explicitly approved by the user.
 *
 * It never receives:
 *
 * - E2EE conversation keys
 * - device private keys
 * - identity private keys
 * - Supabase session tokens
 * - raw conversation objects
 * - attachments
 *
 * Each AI request gets a fresh clone of a clean baseline LanguageModel
 * session so unrelated requests do not share conversational history.
 */

import type {
  WithraAIAction,
  WithraAIProviderRequest,
} from "@/lib/withra-ai";

/* ==========================================================================
   Presentation
   ========================================================================== */

export const WITHRA_LOCAL_AI_MODEL =
  "Chrome Built-in LanguageModel";

export const WITHRA_LOCAL_AI_LABEL =
  "Withra Local";

/* ==========================================================================
   Public types
   ========================================================================== */

export type WithraAILoadProgress = {
  progress: number | null;
  text: string;
};

export type WithraAILocalResult = {
  text: string;
  model: string;
  local: true;
};

export type RunWithraAILocalInput = {
  request: WithraAIProviderRequest;

  onProgress?: (
    progress: WithraAILoadProgress
  ) => void;
};

/* ==========================================================================
   LanguageModel configuration
   ========================================================================== */

const LANGUAGE_OPTIONS = {
  expectedInputs: [
    {
      type: "text" as const,
      languages: ["en"],
    },
  ],

  expectedOutputs: [
    {
      type: "text" as const,
      languages: ["en"],
    },
  ],
};

const SYSTEM_PROMPT = [
  "You are Withra, an optional AI assistant inside WITHRA, a private human-to-human messaging application.",
  "",
  "You help the current user. You are not another participant in their conversation.",
  "",
  "PRIVACY RULES:",
  "- Use only information explicitly supplied in the current request.",
  "- Never imply that you can see the user's full conversation.",
  "- Never imply that you have ongoing access to messages.",
  "- Never claim to have read an attachment unless its content was explicitly supplied.",
  "- Never invent what another participant said, meant, agreed to, intended, or did.",
  "",
  "OUTPUT RULES:",
  "- Follow the user's requested task directly.",
  "- Keep responses natural and useful.",
  "- When drafting or rewriting a message, return the ready-to-use text without reproducing the transcript.",
  "- Do not use speaker labels unless specifically requested.",
  "- Never claim that an AI-generated message has already been sent.",
].join("\n");

/* ==========================================================================
   Session types
   ========================================================================== */

type NativeLanguageModelSession =
  Awaited<
    ReturnType<
      typeof LanguageModel.create
    >
  >;

/* ==========================================================================
   Baseline session
   ========================================================================== */

/**
 * The baseline contains system instructions only.
 *
 * Every independent AI request receives a clone of this session. The clone is
 * destroyed immediately after the request finishes.
 */
let baseSessionPromise:
  | Promise<NativeLanguageModelSession>
  | null = null;

/* ==========================================================================
   Browser support
   ========================================================================== */

export function supportsWithraLocalAI(): boolean {
  return (
    typeof window !== "undefined" &&
    "LanguageModel" in globalThis &&
    typeof LanguageModel !==
      "undefined" &&
    typeof LanguageModel.availability ===
      "function" &&
    typeof LanguageModel.create ===
      "function"
  );
}

/* ==========================================================================
   Availability
   ========================================================================== */

async function ensureAvailable(
  onProgress?: (
    progress: WithraAILoadProgress
  ) => void
): Promise<void> {
  if (!supportsWithraLocalAI()) {
    throw new Error(
      "Withra Local is not available in this browser yet."
    );
  }

  onProgress?.({
    progress: 0,
    text:
      "Checking Withra Local…",
  });

  const availability =
    await LanguageModel.availability(
      LANGUAGE_OPTIONS
    );

  switch (availability) {
    case "available":
      onProgress?.({
        progress: 1,
        text:
          "Withra Local is ready.",
      });

      return;

    case "downloadable":
      onProgress?.({
        progress: 0,
        text:
          "Preparing the browser's local AI model…",
      });

      return;

    case "downloading":
      onProgress?.({
        progress: null,
        text:
          "The browser is preparing its local AI model…",
      });

      return;

    case "unavailable":
    default:
      throw new Error(
        "This browser or device cannot currently run Withra Local."
      );
  }
}

/* ==========================================================================
   Baseline creation
   ========================================================================== */

async function getBaseSession(
  onProgress?: (
    progress: WithraAILoadProgress
  ) => void
): Promise<NativeLanguageModelSession> {
  if (baseSessionPromise) {
    return baseSessionPromise;
  }

  baseSessionPromise =
    createBaseSession(
      onProgress
    ).catch((error) => {
      baseSessionPromise =
        null;

      throw error;
    });

  return baseSessionPromise;
}

async function createBaseSession(
  onProgress?: (
    progress: WithraAILoadProgress
  ) => void
): Promise<NativeLanguageModelSession> {
  await ensureAvailable(
    onProgress
  );

  onProgress?.({
    progress: 0,
    text:
      "Starting Withra Local…",
  });

  const session =
    await LanguageModel.create({
      ...LANGUAGE_OPTIONS,

      initialPrompts: [
        {
          role: "system",
          content:
            SYSTEM_PROMPT,
        },
      ],

      monitor(monitor) {
        monitor.addEventListener(
          "downloadprogress",
          (event) => {
            const loaded =
              typeof event.loaded ===
                "number"
                ? Math.max(
                    0,
                    Math.min(
                      1,
                      event.loaded
                    )
                  )
                : null;

            onProgress?.({
              progress:
                loaded,

              text:
                loaded === null
                  ? "Preparing the browser's local AI model…"
                  : `Preparing Withra Local… ${Math.round(
                      loaded * 100
                    )}%`,
            });
          }
        );
      },
    });

  onProgress?.({
    progress: 1,
    text:
      "Withra Local is ready.",
  });

  return session;
}

/* ==========================================================================
   Task prompting
   ========================================================================== */

function actionInstruction(
  action: WithraAIAction
): string {
  switch (action) {
    case "draft":
      return [
        "Write one ready-to-send message for the user.",
        "Return only the proposed message.",
        "Do not explain it.",
        "Do not reproduce the conversation transcript.",
        "Do not use headings or speaker labels.",
      ].join(" ");

    case "rewrite":
      return [
        "Rewrite the requested text naturally.",
        "Return the rewritten text directly.",
        "Preserve the intended meaning.",
        "Do not reproduce the conversation transcript.",
      ].join(" ");

    case "summarize":
      return [
        "Summarize only the approved conversation context.",
        "Be concise.",
        "Mention decisions and next steps only when they actually appear.",
        "Do not invent details.",
      ].join(" ");

    case "plan":
      return [
        "Create a concise practical plan using only the information supplied.",
        "Use clear actionable steps.",
        "Do not invent commitments by conversation participants.",
      ].join(" ");

    case "ask":
    default:
      return [
        "Answer the user's request directly.",
        "Use approved conversation context only when it is relevant.",
        "Do not pretend you can see anything that was not supplied.",
      ].join(" ");
  }
}

function formatApprovedContext(
  request: WithraAIProviderRequest
): string {
  if (
    request.approvedContext.length ===
    0
  ) {
    return "No conversation messages were shared.";
  }

  return request.approvedContext
    .map(
      (
        message,
        index
      ) => {
        const speaker =
          message.sender ===
          "you"
            ? "You"
            : "Other participant";

        return `${index + 1}. ${speaker}: ${message.body}`;
      }
    )
    .join("\n");
}

function buildPrompt(
  request: WithraAIProviderRequest
): string {
  const task =
    actionInstruction(
      request.action
    );

  return [
    "TASK",
    task,
    "",
    "USER REQUEST",
    request.instruction,
    "",
    "APPROVED CONVERSATION CONTEXT",
    formatApprovedContext(
      request
    ),
    "",
    request.action ===
    "draft"
      ? "Return only the message the user could send. No heading, explanation, transcript, or speaker label."
      : "Respond directly to the user's request.",
  ].join("\n");
}

/* ==========================================================================
   Output cleanup
   ========================================================================== */

function cleanResponse(
  value: string
): string {
  let text =
    value.trim();

  text = text.replace(
    /^(draft|reply|message|assistant|withra)\s*:\s*/i,
    ""
  );

  if (
    text.startsWith('"') &&
    text.endsWith('"') &&
    text.length > 1
  ) {
    text =
      text.slice(
        1,
        -1
      );
  }

  return text.trim();
}

/* ==========================================================================
   Inference
   ========================================================================== */

export async function runWithraAILocal(
  input: RunWithraAILocalInput
): Promise<WithraAILocalResult> {
  const instruction =
    input.request.instruction.trim();

  if (!instruction) {
    throw new Error(
      "WITHRA AI requires a request."
    );
  }

  const baseSession =
    await getBaseSession(
      input.onProgress
    );

  input.onProgress?.({
    progress: 1,
    text:
      "Preparing your private AI request…",
  });

  /**
   * A fresh clone prevents previous AI prompts/responses from becoming hidden
   * context for a new request.
   */
  const taskSession =
    await baseSession.clone();

  try {
    input.onProgress?.({
      progress: 1,
      text:
        "Withra is thinking locally…",
    });

    const response =
      await taskSession.prompt(
        buildPrompt(
          input.request
        )
      );

    const text =
      cleanResponse(
        response
      );

    if (!text) {
      throw new Error(
        "WITHRA AI finished without returning a response."
      );
    }

    input.onProgress?.({
      progress: 1,
      text:
        "Withra Local is ready.",
    });

    return {
      text,

      model:
        WITHRA_LOCAL_AI_MODEL,

      local: true,
    };
  } finally {
    /**
     * Explicitly release each request-specific session once its result is
     * complete. The clean baseline remains available for the next request.
     */
    taskSession.destroy();
  }
}

/* ==========================================================================
   Recovery / cleanup
   ========================================================================== */

export function resetWithraLocalAIEngine(): void {
  if (!baseSessionPromise) {
    return;
  }

  const pending =
    baseSessionPromise;

  baseSessionPromise =
    null;

  void pending
    .then((session) => {
      session.destroy();
    })
    .catch(() => {
      // Failed session creation has already been discarded.
    });
}