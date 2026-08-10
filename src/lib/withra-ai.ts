/**
 * WITHRA AI
 *
 * Explicit-context AI assistance for private and E2EE conversations.
 *
 * CORE SECURITY RULE
 * ------------------
 *
 * WITHRA AI has NO automatic access to conversation history.
 *
 * Decrypted messages may be supplied to AI only after the user deliberately
 * chooses the context they want to share.
 *
 * This module does not call an AI model.
 *
 * It creates the exact, reviewable payload that a user may later approve for
 * AI processing.
 *
 * Future providers can include:
 *
 * - browser-local/open-weight inference
 * - Mabojolu / Westforge AI infrastructure
 * - another explicitly configured provider
 *
 * The privacy contract stays the same regardless of provider.
 */

import type { Message } from "@/lib/types";

/* ==========================================================================
   Constants
   ========================================================================== */

export const WITHRA_AI_CONTEXT_VERSION = 1;

export const WITHRA_AI_MAX_CONTEXT_MESSAGES = 40;

export const WITHRA_AI_MAX_CONTEXT_CHARACTERS = 24_000;

/* ==========================================================================
   Assistant actions
   ========================================================================== */

export type WithraAIAction =
  | "ask"
  | "draft"
  | "rewrite"
  | "summarize"
  | "plan";

export type WithraAIContextMode =
  | "none"
  | "recent"
  | "selected";

/* ==========================================================================
   Public payload types
   ========================================================================== */

export type WithraAISharedMessage = {
  messageId: string;
  sender: "you" | "other";
  body: string;
  createdAt: string;
};

export type WithraAIContextPackage = {
  version: 1;

  conversationId: string;

  action: WithraAIAction;

  instruction: string;

  contextMode: WithraAIContextMode;

  messages: WithraAISharedMessage[];

  messageCount: number;

  characterCount: number;

  createdAt: string;
};

export type BuildWithraAIContextInput = {
  conversationId: string;

  currentUserId: string;

  action: WithraAIAction;

  instruction: string;

  contextMode: WithraAIContextMode;

  messages: Message[];

  selectedMessageIds?: string[];

  recentMessageCount?: number;
};

/* ==========================================================================
   Action presentation
   ========================================================================== */

export const WITHRA_AI_ACTIONS: ReadonlyArray<{
  id: WithraAIAction;
  label: string;
  description: string;
}> = [
  {
    id: "ask",
    label: "Ask Withra",
    description:
      "Ask for help without automatically sharing your conversation.",
  },
  {
    id: "draft",
    label: "Draft a reply",
    description:
      "Create a response based only on the context you choose to share.",
  },
  {
    id: "rewrite",
    label: "Rewrite",
    description:
      "Improve wording, tone or clarity without sending anything automatically.",
  },
  {
    id: "summarize",
    label: "Summarize",
    description:
      "Summarize only the messages you explicitly approve.",
  },
  {
    id: "plan",
    label: "Make a plan",
    description:
      "Turn approved conversation context into steps, tasks or decisions.",
  },
];

/* ==========================================================================
   Context construction
   ========================================================================== */

/**
 * Creates the exact AI context package the user will preview before approval.
 *
 * IMPORTANT:
 *
 * `messages` supplied here may already have been decrypted locally by WITHRA.
 *
 * This function NEVER sends them anywhere.
 */
export function buildWithraAIContext(
  input: BuildWithraAIContextInput
): WithraAIContextPackage {
  const conversationId =
    input.conversationId.trim();

  const currentUserId =
    input.currentUserId.trim();

  const instruction =
    input.instruction.trim();

  if (!conversationId) {
    throw new Error(
      "WITHRA AI requires a conversation."
    );
  }

  if (!currentUserId) {
    throw new Error(
      "WITHRA AI requires the current user."
    );
  }

  if (!instruction) {
    throw new Error(
      "Tell Withra what you want help with."
    );
  }

  let chosenMessages: Message[] = [];

  if (input.contextMode === "recent") {
    const requestedCount =
      input.recentMessageCount ?? 10;

    const count = Math.max(
      1,
      Math.min(
        WITHRA_AI_MAX_CONTEXT_MESSAGES,
        requestedCount
      )
    );

    /**
     * useConversation stores newest messages first.
     *
     * We take the newest N but reverse them before building the AI payload so
     * the preview and future model input read naturally from oldest → newest.
     */
    chosenMessages = input.messages
      .slice(0, count)
      .reverse();
  }

  if (input.contextMode === "selected") {
    const selectedIds =
      new Set(
        input.selectedMessageIds ?? []
      );

    chosenMessages = input.messages
      .filter((message) =>
        selectedIds.has(message.id)
      )
      .slice(
        0,
        WITHRA_AI_MAX_CONTEXT_MESSAGES
      )
      .reverse();
  }

  if (input.contextMode === "none") {
    chosenMessages = [];
  }

  const sharedMessages: WithraAISharedMessage[] =
    [];

  let characterCount = 0;

  for (const message of chosenMessages) {
    const body =
      message.body.trim();

    if (!body) {
      continue;
    }

    /**
     * WITHRA AI v1 shares message text only.
     *
     * Attachments remain excluded unless we later build a separate, explicit
     * attachment-consent flow.
     */
    const remaining =
      WITHRA_AI_MAX_CONTEXT_CHARACTERS -
      characterCount;

    if (remaining <= 0) {
      break;
    }

    const clippedBody =
      body.length > remaining
        ? body.slice(0, remaining)
        : body;

    sharedMessages.push({
      messageId: message.id,

      sender:
        message.sender_id ===
        currentUserId
          ? "you"
          : "other",

      body: clippedBody,

      createdAt:
        message.created_at,
    });

    characterCount +=
      clippedBody.length;

    if (
      characterCount >=
      WITHRA_AI_MAX_CONTEXT_CHARACTERS
    ) {
      break;
    }
  }

  return {
    version: 1,

    conversationId,

    action:
      input.action,

    instruction,

    contextMode:
      input.contextMode,

    messages:
      sharedMessages,

    messageCount:
      sharedMessages.length,

    characterCount,

    createdAt:
      new Date().toISOString(),
  };
}

/* ==========================================================================
   Human-readable preview
   ========================================================================== */

/**
 * Generates the exact text representation shown to the user before any future
 * remote AI provider receives approved conversation context.
 */
export function createWithraAIContextPreview(
  context: WithraAIContextPackage
): string {
  if (
    context.messages.length === 0
  ) {
    return "No conversation messages will be shared.";
  }

  return context.messages
    .map((message) => {
      const speaker =
        message.sender === "you"
          ? "You"
          : "Other participant";

      return `${speaker}: ${message.body}`;
    })
    .join("\n\n");
}

/* ==========================================================================
   Privacy disclosure
   ========================================================================== */

export function getWithraAIPrivacyDisclosure(
  context: WithraAIContextPackage
): string {
  if (
    context.contextMode === "none"
  ) {
    return "WITHRA AI will receive your request only. No conversation messages are included.";
  }

  return `WITHRA AI will receive your request plus ${context.messageCount} conversation ${
    context.messageCount === 1
      ? "message"
      : "messages"
  } that you selected for this request.`;
}

/* ==========================================================================
   Future provider request
   ========================================================================== */

/**
 * This is the only shape a future WITHRA AI provider should receive.
 *
 * It intentionally contains no:
 *
 * - conversation encryption key
 * - private device key
 * - private identity key
 * - Supabase session token
 * - entire conversation object
 *
 * Only explicitly approved text is present.
 */
export type WithraAIProviderRequest = {
  version: 1;

  action: WithraAIAction;

  instruction: string;

  approvedContext: WithraAISharedMessage[];
};

export function createWithraAIProviderRequest(
  context: WithraAIContextPackage
): WithraAIProviderRequest {
  return {
    version: 1,

    action:
      context.action,

    instruction:
      context.instruction,

    approvedContext:
      context.messages.map(
        (message) => ({
          ...message,
        })
      ),
  };
}