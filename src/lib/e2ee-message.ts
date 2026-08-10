/**
 * WITHRA E2EE v1
 *
 * Message encryption and decryption.
 *
 * Plaintext enters this module only inside the participant's browser.
 *
 * Supabase will eventually receive:
 *
 * - message id
 * - conversation id
 * - sender id
 * - sender device id
 * - key epoch
 * - encryption version
 * - nonce
 * - ciphertext
 * - timestamps / routing metadata
 *
 * Supabase must NOT receive the plaintext message body for an E2EE conversation.
 */

import {
  base64UrlToBytes,
  bytesToBase64Url,
} from "@/lib/e2ee";
import { getLocalConversationKey } from "@/lib/e2ee-conversation";

/* ==========================================================================
   Constants
   ========================================================================== */

const E2EE_VERSION = 1;
const DEFAULT_KEY_EPOCH = 1;

const AES_GCM_NONCE_BYTES = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/* ==========================================================================
   Public types
   ========================================================================== */

export type EncryptedMessagePayload = {
  messageId: string;
  conversationId: string;
  senderId: string;
  senderDeviceId: string;

  encryptionVersion: 1;
  keyEpoch: number;

  ciphertext: string;
  nonce: string;
};

export type EncryptMessageInput = {
  userId: string;
  conversationId: string;
  senderDeviceId: string;
  plaintext: string;

  messageId?: string;
  keyEpoch?: number;
};

export type DecryptMessageInput = {
  userId: string;

  messageId: string;
  conversationId: string;
  senderId: string;
  senderDeviceId: string;

  ciphertext: string;
  nonce: string;

  encryptionVersion: number;
  keyEpoch: number;
};

/* ==========================================================================
   Browser / buffer helpers
   ========================================================================== */

function assertBrowserCrypto(): void {
  if (
    typeof window === "undefined" ||
    !window.isSecureContext ||
    !globalThis.crypto ||
    !globalThis.crypto.subtle
  ) {
    throw new Error(
      "WITHRA message encryption requires a secure browser context."
    );
  }
}

function toArrayBuffer(
  bytes: Uint8Array
): ArrayBuffer {
  const copy =
    new Uint8Array(
      bytes.byteLength
    );

  copy.set(bytes);

  return copy.buffer;
}

function textToArrayBuffer(
  value: string
): ArrayBuffer {
  return toArrayBuffer(
    encoder.encode(value)
  );
}

function randomNonce(): Uint8Array<ArrayBuffer> {
  const nonce =
    new Uint8Array(
      AES_GCM_NONCE_BYTES
    );

  crypto.getRandomValues(
    nonce
  );

  return nonce;
}

/* ==========================================================================
   Authenticated message metadata
   ========================================================================== */

/**
 * AES-GCM Additional Authenticated Data.
 *
 * These values do not need to be secret, but they MUST be cryptographically
 * bound to the ciphertext.
 *
 * This prevents a valid encrypted message from being copied to another:
 *
 * - conversation
 * - sender
 * - message id
 * - device
 * - key epoch
 *
 * without AES-GCM authentication failing during decryption.
 */
function messageAdditionalData({
  messageId,
  conversationId,
  senderId,
  senderDeviceId,
  keyEpoch,
}: {
  messageId: string;
  conversationId: string;
  senderId: string;
  senderDeviceId: string;
  keyEpoch: number;
}): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "message",
      messageId,
      conversationId,
      senderId,
      senderDeviceId,
      String(keyEpoch),
    ].join("|")
  );
}

/* ==========================================================================
   Encrypt
   ========================================================================== */

/**
 * Encrypt one WITHRA message locally.
 *
 * The plaintext returned from the composer should be passed directly into this
 * function instead of being inserted into messages.body.
 */
export async function encryptMessage(
  input: EncryptMessageInput
): Promise<EncryptedMessagePayload> {
  assertBrowserCrypto();

  const userId =
    input.userId.trim();

  const conversationId =
    input.conversationId.trim();

  const senderDeviceId =
    input.senderDeviceId.trim();

  const plaintext =
    input.plaintext;

  const keyEpoch =
    input.keyEpoch ??
    DEFAULT_KEY_EPOCH;

  const messageId =
    input.messageId?.trim() ||
    crypto.randomUUID();

  if (!userId) {
    throw new Error(
      "WITHRA requires the current user before encrypting a message."
    );
  }

  if (!conversationId) {
    throw new Error(
      "WITHRA requires a conversation before encrypting a message."
    );
  }

  if (!senderDeviceId) {
    throw new Error(
      "WITHRA requires the sending encryption device."
    );
  }

  if (!messageId) {
    throw new Error(
      "WITHRA could not create a message identifier."
    );
  }

  if (keyEpoch <= 0) {
    throw new Error(
      "WITHRA requires a valid encryption key epoch."
    );
  }

  if (!plaintext.trim()) {
    throw new Error(
      "WITHRA cannot encrypt an empty message."
    );
  }

  const conversationKey =
    await getLocalConversationKey(
      userId,
      conversationId,
      keyEpoch
    );

  if (!conversationKey) {
    throw new Error(
      "This device does not have the conversation encryption key."
    );
  }

  if (
    conversationKey.algorithm.name !==
    "AES-GCM"
  ) {
    throw new Error(
      "WITHRA rejected an unexpected conversation-key algorithm."
    );
  }

  const nonce =
    randomNonce();

  const ciphertext =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            nonce
          ),

        additionalData:
          messageAdditionalData({
            messageId,
            conversationId,
            senderId:
              userId,
            senderDeviceId,
            keyEpoch,
          }),

        tagLength: 128,
      },
      conversationKey,
      textToArrayBuffer(
        plaintext
      )
    );

  return {
    messageId,
    conversationId,

    senderId:
      userId,

    senderDeviceId,

    encryptionVersion:
      E2EE_VERSION,

    keyEpoch,

    ciphertext:
      bytesToBase64Url(
        new Uint8Array(
          ciphertext
        )
      ),

    nonce:
      bytesToBase64Url(
        nonce
      ),
  };
}

/* ==========================================================================
   Decrypt
   ========================================================================== */

/**
 * Decrypt one WITHRA E2EE message locally.
 *
 * Any modification to the ciphertext or authenticated metadata causes
 * AES-GCM authentication to fail.
 */
export async function decryptMessage(
  input: DecryptMessageInput
): Promise<string> {
  assertBrowserCrypto();

  if (
    input.encryptionVersion !==
    E2EE_VERSION
  ) {
    throw new Error(
      `WITHRA cannot decrypt message encryption version ${input.encryptionVersion}.`
    );
  }

  if (input.keyEpoch <= 0) {
    throw new Error(
      "WITHRA rejected an invalid message key epoch."
    );
  }

  const conversationKey =
    await getLocalConversationKey(
      input.userId,
      input.conversationId,
      input.keyEpoch
    );

  if (!conversationKey) {
    throw new Error(
      "This device does not have the key required to decrypt this message."
    );
  }

  const nonce =
    base64UrlToBytes(
      input.nonce
    );

  if (
    nonce.byteLength !==
    AES_GCM_NONCE_BYTES
  ) {
    throw new Error(
      "WITHRA rejected an invalid encrypted-message nonce."
    );
  }

  const ciphertext =
    base64UrlToBytes(
      input.ciphertext
    );

  if (
    ciphertext.byteLength <= 16
  ) {
    throw new Error(
      "WITHRA rejected an invalid encrypted-message payload."
    );
  }

  let plaintextBuffer:
    ArrayBuffer;

  try {
    plaintextBuffer =
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",

          iv:
            toArrayBuffer(
              nonce
            ),

          additionalData:
            messageAdditionalData({
              messageId:
                input.messageId,

              conversationId:
                input.conversationId,

              senderId:
                input.senderId,

              senderDeviceId:
                input.senderDeviceId,

              keyEpoch:
                input.keyEpoch,
            }),

          tagLength: 128,
        },
        conversationKey,
        toArrayBuffer(
          ciphertext
        )
      );
  } catch {
    throw new Error(
      "WITHRA could not authenticate or decrypt this encrypted message."
    );
  }

  return decoder.decode(
    plaintextBuffer
  );
}

/* ==========================================================================
   Local round-trip test
   ========================================================================== */

/**
 * Development helper.
 *
 * Encrypts then decrypts a message on the current device using the stored
 * conversation key.
 *
 * No network request is made.
 */
export async function testLocalMessageRoundTrip({
  userId,
  conversationId,
  senderDeviceId,
  plaintext,
  keyEpoch = DEFAULT_KEY_EPOCH,
}: {
  userId: string;
  conversationId: string;
  senderDeviceId: string;
  plaintext: string;
  keyEpoch?: number;
}): Promise<{
  encrypted: EncryptedMessagePayload;
  decrypted: string;
  matched: boolean;
}> {
  const encrypted =
    await encryptMessage({
      userId,
      conversationId,
      senderDeviceId,
      plaintext,
      keyEpoch,
    });

  const decrypted =
    await decryptMessage({
      userId,

      messageId:
        encrypted.messageId,

      conversationId:
        encrypted.conversationId,

      senderId:
        encrypted.senderId,

      senderDeviceId:
        encrypted.senderDeviceId,

      ciphertext:
        encrypted.ciphertext,

      nonce:
        encrypted.nonce,

      encryptionVersion:
        encrypted.encryptionVersion,

      keyEpoch:
        encrypted.keyEpoch,
    });

  return {
    encrypted,
    decrypted,

    matched:
      decrypted ===
      plaintext,
  };
}

export const WITHRA_MESSAGE_E2EE_VERSION =
  E2EE_VERSION;