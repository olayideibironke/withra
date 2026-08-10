/**
 * WITHRA E2EE v1
 *
 * Conversation-key establishment and recovery.
 *
 * This module:
 *
 * - generates a random AES-256 conversation key locally
 * - keeps the usable conversation key in IndexedDB
 * - keeps a locally sealed recovery copy for interrupted distribution retries
 * - verifies participant device certificates
 * - pins participant identity fingerprints on first use
 * - derives device-to-device wrapping keys with ECDH + HKDF
 * - encrypts the conversation key separately for every participant device
 * - stores only encrypted key envelopes in Supabase
 * - lets a recipient recover the conversation key from its own envelope
 *
 * Supabase NEVER receives the plaintext AES conversation key.
 */

import {
  base64UrlToBytes,
  bytesToBase64Url,
  getLocalE2EEPrivateState,
  importAgreementPublicKey,
  verifyDeviceCertificate,
} from "@/lib/e2ee";
import { getSupabase } from "@/lib/supabase";

/* ==========================================================================
   Protocol constants
   ========================================================================== */

const E2EE_VERSION = 1;
const DEFAULT_KEY_EPOCH = 1;

const LOCAL_DATABASE_NAME =
  "withra-e2ee-conversations-v1";

const LOCAL_DATABASE_VERSION = 1;

const LOCAL_KEY_STORE =
  "conversation-keys";

const LOCAL_VAULT_STORE =
  "vault";

const TRUST_STORE =
  "trusted-identities";

const LOCAL_VAULT_KEY_ID =
  "conversation-key-backup-v1";

const encoder = new TextEncoder();

/* ==========================================================================
   Public types
   ========================================================================== */

export type ConversationKeyDistributionResult = {
  conversationId: string;
  keyEpoch: number;
  localKeyCreated: boolean;
  participantCount: number;
  recipientDeviceCount: number;
  envelopesStored: number;
};

export type ConversationKeyRecoveryResult = {
  conversationId: string;
  keyEpoch: number;
  recovered: boolean;
  senderUserId: string | null;
  senderDeviceId: string | null;
};

/* ==========================================================================
   Remote participant types
   ========================================================================== */

type RemoteIdentity = {
  userId: string;
  keyVersion: number;
  publicJwk: JsonWebKey;
  fingerprint: string;
  algorithm: string;
};

type RemoteDevice = {
  id: string;
  userId: string;
  identityKeyVersion: number;
  agreementPublicJwk: JsonWebKey;
  fingerprint: string;
  signature: string;
  agreementAlgorithm: string;
  label: string | null;
};

type RemoteParticipant = {
  userId: string;
  displayName: string | null;
  username: string | null;
  identity: RemoteIdentity | null;
  devices: RemoteDevice[];
};

type RemoteEnvelope = {
  envelopeId: string;
  keyEpoch: number;
  encryptionVersion: number;

  recipientDeviceId: string;

  senderDeviceId: string;
  senderUserId: string;

  wrappedKey: string;
  wrapNonce: string;
  kdfSalt: string;

  senderAgreementPublicJwk: JsonWebKey;
  senderDeviceFingerprint: string;
  senderDeviceSignature: string;
  senderIdentityKeyVersion: number;

  senderIdentityPublicJwk: JsonWebKey;
  senderIdentityFingerprint: string;
  senderIdentityAlgorithm: string;

  createdAt: string;
};

/* ==========================================================================
   Local IndexedDB records
   ========================================================================== */

type LocalConversationKeyRecord = {
  id: string;

  userId: string;
  conversationId: string;
  keyEpoch: number;
  encryptionVersion: 1;

  key: CryptoKey;

  sealedRawKey: string;
  sealedRawKeyNonce: string;

  createdAt: string;
};

type LocalVaultRecord = {
  id: string;
  key: CryptoKey;
};

type TrustedIdentityRecord = {
  id: string;

  userId: string;
  fingerprint: string;

  firstSeenAt: string;
  lastSeenAt: string;
};

/* ==========================================================================
   Basic helpers
   ========================================================================== */

function assertBrowserCrypto(): void {
  if (
    typeof window === "undefined" ||
    typeof indexedDB === "undefined"
  ) {
    throw new Error(
      "WITHRA conversation encryption is only available in the browser."
    );
  }

  if (!window.isSecureContext) {
    throw new Error(
      "WITHRA conversation encryption requires a secure browser context."
    );
  }

  if (
    !globalThis.crypto ||
    !globalThis.crypto.subtle ||
    !globalThis.crypto.getRandomValues
  ) {
    throw new Error(
      "This browser does not support the cryptography required by WITHRA."
    );
  }
}

function isObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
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

function randomBytes(
  length: number
): Uint8Array<ArrayBuffer> {
  const bytes =
    new Uint8Array(length);

  crypto.getRandomValues(bytes);

  return bytes;
}

/* ==========================================================================
   Local identifiers
   ========================================================================== */

function conversationKeyId(
  userId: string,
  conversationId: string,
  keyEpoch: number
): string {
  return [
    userId,
    conversationId,
    String(keyEpoch),
  ].join(":");
}

function trustedIdentityId(
  userId: string
): string {
  return userId;
}

/* ==========================================================================
   IndexedDB
   ========================================================================== */

function openLocalDatabase(): Promise<IDBDatabase> {
  assertBrowserCrypto();

  return new Promise(
    (resolve, reject) => {
      const request =
        indexedDB.open(
          LOCAL_DATABASE_NAME,
          LOCAL_DATABASE_VERSION
        );

      request.onerror = () => {
        reject(
          request.error ??
            new Error(
              "WITHRA could not open the conversation encryption vault."
            )
        );
      };

      request.onupgradeneeded =
        () => {
          const database =
            request.result;

          if (
            !database.objectStoreNames.contains(
              LOCAL_KEY_STORE
            )
          ) {
            database.createObjectStore(
              LOCAL_KEY_STORE,
              {
                keyPath: "id",
              }
            );
          }

          if (
            !database.objectStoreNames.contains(
              LOCAL_VAULT_STORE
            )
          ) {
            database.createObjectStore(
              LOCAL_VAULT_STORE,
              {
                keyPath: "id",
              }
            );
          }

          if (
            !database.objectStoreNames.contains(
              TRUST_STORE
            )
          ) {
            database.createObjectStore(
              TRUST_STORE,
              {
                keyPath: "id",
              }
            );
          }
        };

      request.onsuccess = () => {
        resolve(
          request.result
        );
      };
    }
  );
}

function requestResult<T>(
  request: IDBRequest<T>
): Promise<T> {
  return new Promise(
    (resolve, reject) => {
      request.onsuccess =
        () => {
          resolve(
            request.result
          );
        };

      request.onerror =
        () => {
          reject(
            request.error ??
              new Error(
                "WITHRA could not read the conversation encryption vault."
              )
          );
        };
    }
  );
}

function transactionComplete(
  transaction: IDBTransaction
): Promise<void> {
  return new Promise(
    (resolve, reject) => {
      transaction.oncomplete =
        () => {
          resolve();
        };

      transaction.onerror =
        () => {
          reject(
            transaction.error ??
              new Error(
                "WITHRA could not update the conversation encryption vault."
              )
          );
        };

      transaction.onabort =
        () => {
          reject(
            transaction.error ??
              new Error(
                "WITHRA conversation encryption vault update was cancelled."
              )
          );
        };
    }
  );
}

/* ==========================================================================
   Local vault key
   ========================================================================== */

/**
 * This non-extractable local AES key protects the locally stored recovery copy
 * of each raw conversation key.
 *
 * Why keep a sealed recovery copy?
 *
 * Conversation distribution can be interrupted after some remote devices have
 * already received envelopes. The browser needs to reuse exactly the same
 * conversation key on retry rather than silently generating a different one.
 */

async function getOrCreateLocalVaultKey(): Promise<CryptoKey> {
  const database =
    await openLocalDatabase();

  try {
    {
      const transaction =
        database.transaction(
          LOCAL_VAULT_STORE,
          "readonly"
        );

      const store =
        transaction.objectStore(
          LOCAL_VAULT_STORE
        );

      const existing =
        (await requestResult(
          store.get(
            LOCAL_VAULT_KEY_ID
          )
        )) as
          | LocalVaultRecord
          | undefined;

      await transactionComplete(
        transaction
      );

      if (existing?.key) {
        if (
          existing.key.extractable
        ) {
          throw new Error(
            "WITHRA rejected an extractable local conversation vault key."
          );
        }

        return existing.key;
      }
    }

    const key =
      await crypto.subtle.generateKey(
        {
          name: "AES-GCM",
          length: 256,
        },
        false,
        [
          "encrypt",
          "decrypt",
        ]
      );

    const transaction =
      database.transaction(
        LOCAL_VAULT_STORE,
        "readwrite"
      );

    transaction
      .objectStore(
        LOCAL_VAULT_STORE
      )
      .put({
        id:
          LOCAL_VAULT_KEY_ID,
        key,
      } satisfies LocalVaultRecord);

    await transactionComplete(
      transaction
    );

    return key;
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Local conversation key storage
   ========================================================================== */

function localBackupAdditionalData(
  userId: string,
  conversationId: string,
  keyEpoch: number
): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "local-conversation-key",
      userId,
      conversationId,
      String(keyEpoch),
    ].join("|")
  );
}

async function saveConversationKeyLocally({
  userId,
  conversationId,
  keyEpoch,
  rawKey,
}: {
  userId: string;
  conversationId: string;
  keyEpoch: number;
  rawKey: Uint8Array<ArrayBuffer>;
}): Promise<CryptoKey> {
  if (
    rawKey.byteLength !== 32
  ) {
    throw new Error(
      "WITHRA rejected an invalid AES-256 conversation key."
    );
  }

  const conversationKey =
    await crypto.subtle.importKey(
      "raw",
      toArrayBuffer(rawKey),
      {
        name: "AES-GCM",
      },
      false,
      [
        "encrypt",
        "decrypt",
      ]
    );

  const vaultKey =
    await getOrCreateLocalVaultKey();

  const backupNonce =
    randomBytes(12);

  const sealed =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv:
          toArrayBuffer(
            backupNonce
          ),
        additionalData:
          localBackupAdditionalData(
            userId,
            conversationId,
            keyEpoch
          ),
        tagLength: 128,
      },
      vaultKey,
      toArrayBuffer(rawKey)
    );

  const record: LocalConversationKeyRecord =
    {
      id:
        conversationKeyId(
          userId,
          conversationId,
          keyEpoch
        ),

      userId,
      conversationId,
      keyEpoch,

      encryptionVersion:
        1,

      key:
        conversationKey,

      sealedRawKey:
        bytesToBase64Url(
          new Uint8Array(
            sealed
          )
        ),

      sealedRawKeyNonce:
        bytesToBase64Url(
          backupNonce
        ),

      createdAt:
        new Date().toISOString(),
    };

  const database =
    await openLocalDatabase();

  try {
    const transaction =
      database.transaction(
        LOCAL_KEY_STORE,
        "readwrite"
      );

    transaction
      .objectStore(
        LOCAL_KEY_STORE
      )
      .put(record);

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }

  return conversationKey;
}

async function readConversationKeyRecord(
  userId: string,
  conversationId: string,
  keyEpoch: number
): Promise<LocalConversationKeyRecord | null> {
  const database =
    await openLocalDatabase();

  try {
    const transaction =
      database.transaction(
        LOCAL_KEY_STORE,
        "readonly"
      );

    const result =
      (await requestResult(
        transaction
          .objectStore(
            LOCAL_KEY_STORE
          )
          .get(
            conversationKeyId(
              userId,
              conversationId,
              keyEpoch
            )
          )
      )) as
        | LocalConversationKeyRecord
        | undefined;

    await transactionComplete(
      transaction
    );

    return result ?? null;
  } finally {
    database.close();
  }
}

async function recoverRawConversationKey(
  record: LocalConversationKeyRecord
): Promise<Uint8Array<ArrayBuffer>> {
  const vaultKey =
    await getOrCreateLocalVaultKey();

  const nonce =
    base64UrlToBytes(
      record.sealedRawKeyNonce
    );

  const ciphertext =
    base64UrlToBytes(
      record.sealedRawKey
    );

  const raw =
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv:
          toArrayBuffer(
            nonce
          ),
        additionalData:
          localBackupAdditionalData(
            record.userId,
            record.conversationId,
            record.keyEpoch
          ),
        tagLength: 128,
      },
      vaultKey,
      toArrayBuffer(
        ciphertext
      )
    );

  const bytes =
    new Uint8Array(raw);

  if (
    bytes.byteLength !== 32
  ) {
    throw new Error(
      "WITHRA recovered an invalid local conversation key."
    );
  }

  return bytes;
}

/* ==========================================================================
   Public local-key API
   ========================================================================== */

export async function getLocalConversationKey(
  userId: string,
  conversationId: string,
  keyEpoch = DEFAULT_KEY_EPOCH
): Promise<CryptoKey | null> {
  assertBrowserCrypto();

  const record =
    await readConversationKeyRecord(
      userId,
      conversationId,
      keyEpoch
    );

  return record?.key ?? null;
}

/* ==========================================================================
   Identity trust
   ========================================================================== */

/**
 * WITHRA pins another participant's identity fingerprint on first use.
 *
 * If the server later presents a different identity key for that same user,
 * this browser stops rather than silently trusting the replacement.
 *
 * A later safety-number UI will let people manually compare these identities.
 */

async function assertTrustedIdentity(
  userId: string,
  fingerprint: string
): Promise<void> {
  const database =
    await openLocalDatabase();

  try {
    const id =
      trustedIdentityId(
        userId
      );

    {
      const transaction =
        database.transaction(
          TRUST_STORE,
          "readonly"
        );

      const existing =
        (await requestResult(
          transaction
            .objectStore(
              TRUST_STORE
            )
            .get(id)
        )) as
          | TrustedIdentityRecord
          | undefined;

      await transactionComplete(
        transaction
      );

      if (existing) {
        if (
          existing.fingerprint !==
          fingerprint
        ) {
          throw new Error(
            "WITHRA detected a changed encryption identity for this participant. Encryption was stopped instead of trusting the new key automatically."
          );
        }

        const updateTransaction =
          database.transaction(
            TRUST_STORE,
            "readwrite"
          );

        updateTransaction
          .objectStore(
            TRUST_STORE
          )
          .put({
            ...existing,
            lastSeenAt:
              new Date().toISOString(),
          } satisfies TrustedIdentityRecord);

        await transactionComplete(
          updateTransaction
        );

        return;
      }
    }

    const now =
      new Date().toISOString();

    const transaction =
      database.transaction(
        TRUST_STORE,
        "readwrite"
      );

    transaction
      .objectStore(
        TRUST_STORE
      )
      .put({
        id,
        userId,
        fingerprint,
        firstSeenAt: now,
        lastSeenAt: now,
      } satisfies TrustedIdentityRecord);

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Remote participant parsing
   ========================================================================== */

function parseIdentity(
  value: unknown
): RemoteIdentity | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.user_id !==
      "string" ||
    typeof value.key_version !==
      "number" ||
    !isObject(
      value.identity_public_jwk
    ) ||
    typeof value.identity_fingerprint !==
      "string" ||
    typeof value.algorithm !==
      "string"
  ) {
    return null;
  }

  return {
    userId:
      value.user_id,

    keyVersion:
      value.key_version,

    publicJwk:
      value.identity_public_jwk as JsonWebKey,

    fingerprint:
      value.identity_fingerprint,

    algorithm:
      value.algorithm,
  };
}

function parseDevice(
  value: unknown
): RemoteDevice | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.id !==
      "string" ||
    typeof value.user_id !==
      "string" ||
    typeof value.identity_key_version !==
      "number" ||
    !isObject(
      value.agreement_public_jwk
    ) ||
    typeof value.device_key_fingerprint !==
      "string" ||
    typeof value.device_signature !==
      "string" ||
    typeof value.agreement_algorithm !==
      "string"
  ) {
    return null;
  }

  return {
    id:
      value.id,

    userId:
      value.user_id,

    identityKeyVersion:
      value.identity_key_version,

    agreementPublicJwk:
      value.agreement_public_jwk as JsonWebKey,

    fingerprint:
      value.device_key_fingerprint,

    signature:
      value.device_signature,

    agreementAlgorithm:
      value.agreement_algorithm,

    label:
      typeof value.device_label ===
      "string"
        ? value.device_label
        : null,
  };
}

function parseParticipant(
  value: unknown
): RemoteParticipant | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.user_id !==
    "string"
  ) {
    return null;
  }

  const devices =
    Array.isArray(value.devices)
      ? value.devices
          .map(
            parseDevice
          )
          .filter(
            (
              device
            ): device is RemoteDevice =>
              device !== null
          )
      : [];

  return {
    userId:
      value.user_id,

    displayName:
      typeof value.display_name ===
      "string"
        ? value.display_name
        : null,

    username:
      typeof value.username ===
      "string"
        ? value.username
        : null,

    identity:
      parseIdentity(
        value.identity
      ),

    devices,
  };
}

async function getConversationParticipants(
  conversationId: string
): Promise<RemoteParticipant[]> {
  const {
    data,
    error,
  } = await getSupabase().rpc(
    "get_conversation_e2ee_participants",
    {
      target_conversation_id:
        conversationId,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not load conversation encryption participants. ${error.message}`
    );
  }

  if (!Array.isArray(data)) {
    throw new Error(
      "WITHRA received an invalid conversation encryption directory."
    );
  }

  const participants =
    data
      .map(
        parseParticipant
      )
      .filter(
        (
          participant
        ): participant is RemoteParticipant =>
          participant !== null
      );

  if (
    participants.length === 0
  ) {
    throw new Error(
      "WITHRA could not find the conversation participants."
    );
  }

  return participants;
}

/* ==========================================================================
   Participant validation
   ========================================================================== */

async function validateParticipants({
  currentUserId,
  participants,
  localIdentityFingerprint,
  localDeviceId,
  localDeviceFingerprint,
}: {
  currentUserId: string;
  participants: RemoteParticipant[];
  localIdentityFingerprint: string;
  localDeviceId: string;
  localDeviceFingerprint: string;
}): Promise<void> {
  const currentParticipant =
    participants.find(
      (participant) =>
        participant.userId ===
        currentUserId
    );

  if (!currentParticipant) {
    throw new Error(
      "The current user is not listed as a member of this encrypted conversation."
    );
  }

  for (
    const participant of participants
  ) {
    if (!participant.identity) {
      const name =
        participant.username
          ? `@${participant.username}`
          : participant.displayName ??
            "A conversation member";

      throw new Error(
        `${name} has not finished setting up WITHRA encryption yet.`
      );
    }

    if (
      participant.devices.length ===
      0
    ) {
      const name =
        participant.username
          ? `@${participant.username}`
          : participant.displayName ??
            "A conversation member";

      throw new Error(
        `${name} does not have an active WITHRA encryption device yet.`
      );
    }

    if (
      participant.userId ===
      currentUserId
    ) {
      if (
        participant.identity
          .fingerprint !==
        localIdentityFingerprint
      ) {
        throw new Error(
          "This browser's WITHRA identity does not match the identity registered for the current account."
        );
      }
    } else {
      await assertTrustedIdentity(
        participant.userId,
        participant.identity
          .fingerprint
      );
    }

    for (
      const device of participant.devices
    ) {
      if (
        device.userId !==
        participant.userId
      ) {
        throw new Error(
          "WITHRA rejected an encryption device assigned to the wrong participant."
        );
      }

      if (
        device.identityKeyVersion !==
        participant.identity
          .keyVersion
      ) {
        throw new Error(
          "WITHRA rejected an encryption device signed by an unexpected identity-key version."
        );
      }

      const verified =
        await verifyDeviceCertificate({
          userId:
            participant.userId,

          deviceId:
            device.id,

          identityPublicJwk:
            participant.identity
              .publicJwk,

          agreementPublicJwk:
            device
              .agreementPublicJwk,

          signature:
            device.signature,
        });

      if (!verified) {
        throw new Error(
          "WITHRA rejected an encryption device with an invalid identity signature."
        );
      }

      if (
        participant.userId ===
          currentUserId &&
        device.id ===
          localDeviceId &&
        device.fingerprint !==
          localDeviceFingerprint
      ) {
        throw new Error(
          "WITHRA detected a fingerprint mismatch for this browser's encryption device."
        );
      }
    }
  }

  if (
    !currentParticipant.devices.some(
      (device) =>
        device.id ===
        localDeviceId
    )
  ) {
    throw new Error(
      "This browser is not registered as an active encryption device for the current account."
    );
  }
}

/* ==========================================================================
   ECDH + HKDF wrapping key
   ========================================================================== */

function wrappingContext({
  conversationId,
  keyEpoch,
  senderDeviceId,
  recipientDeviceId,
}: {
  conversationId: string;
  keyEpoch: number;
  senderDeviceId: string;
  recipientDeviceId: string;
}): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "conversation-key-wrap",
      conversationId,
      String(keyEpoch),
      senderDeviceId,
      recipientDeviceId,
    ].join("|")
  );
}

async function deriveWrappingKey({
  privateAgreementKey,
  remoteAgreementPublicJwk,
  salt,
  conversationId,
  keyEpoch,
  senderDeviceId,
  recipientDeviceId,
}: {
  privateAgreementKey: CryptoKey;
  remoteAgreementPublicJwk: JsonWebKey;
  salt: Uint8Array<ArrayBuffer>;
  conversationId: string;
  keyEpoch: number;
  senderDeviceId: string;
  recipientDeviceId: string;
}): Promise<CryptoKey> {
  const remotePublicKey =
    await importAgreementPublicKey(
      remoteAgreementPublicJwk
    );

  const sharedSecret =
    await crypto.subtle.deriveBits(
      {
        name: "ECDH",
        public:
          remotePublicKey,
      },
      privateAgreementKey,
      256
    );

  const hkdfMaterial =
    await crypto.subtle.importKey(
      "raw",
      sharedSecret,
      "HKDF",
      false,
      [
        "deriveKey",
      ]
    );

  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",

      salt:
        toArrayBuffer(
          salt
        ),

      info:
        wrappingContext({
          conversationId,
          keyEpoch,
          senderDeviceId,
          recipientDeviceId,
        }),
    },
    hkdfMaterial,
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    [
      "encrypt",
      "decrypt",
    ]
  );
}

/* ==========================================================================
   Key-envelope encryption
   ========================================================================== */

function envelopeAdditionalData({
  conversationId,
  keyEpoch,
  senderDeviceId,
  recipientDeviceId,
}: {
  conversationId: string;
  keyEpoch: number;
  senderDeviceId: string;
  recipientDeviceId: string;
}): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "conversation-key-envelope",
      conversationId,
      String(keyEpoch),
      senderDeviceId,
      recipientDeviceId,
    ].join("|")
  );
}

async function createEncryptedEnvelope({
  rawConversationKey,
  privateAgreementKey,
  recipientDevice,
  conversationId,
  keyEpoch,
  senderDeviceId,
}: {
  rawConversationKey: Uint8Array<ArrayBuffer>;
  privateAgreementKey: CryptoKey;
  recipientDevice: RemoteDevice;
  conversationId: string;
  keyEpoch: number;
  senderDeviceId: string;
}): Promise<{
  wrappedKey: string;
  wrapNonce: string;
  kdfSalt: string;
}> {
  const salt =
    randomBytes(32);

  const nonce =
    randomBytes(12);

  const wrappingKey =
    await deriveWrappingKey({
      privateAgreementKey,

      remoteAgreementPublicJwk:
        recipientDevice
          .agreementPublicJwk,

      salt,

      conversationId,
      keyEpoch,

      senderDeviceId,

      recipientDeviceId:
        recipientDevice.id,
    });

  const ciphertext =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            nonce
          ),

        additionalData:
          envelopeAdditionalData({
            conversationId,
            keyEpoch,
            senderDeviceId,

            recipientDeviceId:
              recipientDevice.id,
          }),

        tagLength: 128,
      },
      wrappingKey,
      toArrayBuffer(
        rawConversationKey
      )
    );

  return {
    wrappedKey:
      bytesToBase64Url(
        new Uint8Array(
          ciphertext
        )
      ),

    wrapNonce:
      bytesToBase64Url(
        nonce
      ),

    kdfSalt:
      bytesToBase64Url(
        salt
      ),
  };
}

/* ==========================================================================
   Store remote envelope
   ========================================================================== */

async function storeEnvelope({
  conversationId,
  keyEpoch,
  senderDeviceId,
  recipientDeviceId,
  wrappedKey,
  wrapNonce,
  kdfSalt,
}: {
  conversationId: string;
  keyEpoch: number;
  senderDeviceId: string;
  recipientDeviceId: string;
  wrappedKey: string;
  wrapNonce: string;
  kdfSalt: string;
}): Promise<void> {
  const {
    error,
  } = await getSupabase().rpc(
    "store_conversation_key_envelope",
    {
      target_conversation_id:
        conversationId,

      target_key_epoch:
        keyEpoch,

      target_sender_device_id:
        senderDeviceId,

      target_recipient_device_id:
        recipientDeviceId,

      target_wrapped_key:
        wrappedKey,

      target_wrap_nonce:
        wrapNonce,

      target_kdf_salt:
        kdfSalt,

      target_encryption_version:
        E2EE_VERSION,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not store a participant's encrypted conversation key. ${error.message}`
    );
  }
}

/* ==========================================================================
   Conversation-key distribution
   ========================================================================== */

/**
 * Create or reuse the local conversation key and distribute encrypted copies to
 * every OTHER active participant device.
 *
 * The initiating device already has the key locally and therefore does not
 * receive an envelope addressed to itself.
 *
 * This function does NOT activate the conversation. Activation is a separate
 * step after key distribution has been verified.
 */
export async function ensureConversationKeyDistribution({
  userId,
  conversationId,
  keyEpoch = DEFAULT_KEY_EPOCH,
}: {
  userId: string;
  conversationId: string;
  keyEpoch?: number;
}): Promise<ConversationKeyDistributionResult> {
  assertBrowserCrypto();

  if (
    !userId.trim() ||
    !conversationId.trim()
  ) {
    throw new Error(
      "WITHRA requires a user and conversation before distributing encryption keys."
    );
  }

  if (keyEpoch <= 0) {
    throw new Error(
      "WITHRA requires a valid conversation-key epoch."
    );
  }

  const localState =
    await getLocalE2EEPrivateState(
      userId
    );

  const localBundle =
    localState.publicBundle;

  if (
    localBundle.userId !==
    userId
  ) {
    throw new Error(
      "WITHRA local encryption identity does not belong to the current account."
    );
  }

  const participants =
    await getConversationParticipants(
      conversationId
    );

  await validateParticipants({
    currentUserId:
      userId,

    participants,

    localIdentityFingerprint:
      localBundle.identity
        .fingerprint,

    localDeviceId:
      localBundle.device.id,

    localDeviceFingerprint:
      localBundle.device
        .fingerprint,
  });

  let record =
    await readConversationKeyRecord(
      userId,
      conversationId,
      keyEpoch
    );

  let rawConversationKey:
    Uint8Array<ArrayBuffer>;

  let localKeyCreated =
    false;

  if (record) {
    rawConversationKey =
      await recoverRawConversationKey(
        record
      );
  } else {
    rawConversationKey =
      randomBytes(32);

    await saveConversationKeyLocally({
      userId,
      conversationId,
      keyEpoch,
      rawKey:
        rawConversationKey,
    });

    localKeyCreated =
      true;

    record =
      await readConversationKeyRecord(
        userId,
        conversationId,
        keyEpoch
      );

    if (!record) {
      throw new Error(
        "WITHRA created a conversation key but could not confirm its local storage."
      );
    }
  }

  const recipientDevices =
    participants
      .flatMap(
        (participant) =>
          participant.devices
      )
      .filter(
        (device) =>
          device.id !==
          localBundle.device.id
      );

  let envelopesStored = 0;

  for (
    const recipientDevice of recipientDevices
  ) {
    const envelope =
      await createEncryptedEnvelope({
        rawConversationKey,

        privateAgreementKey:
          localState
            .agreementPrivateKey,

        recipientDevice,

        conversationId,
        keyEpoch,

        senderDeviceId:
          localBundle.device.id,
      });

    await storeEnvelope({
      conversationId,
      keyEpoch,

      senderDeviceId:
        localBundle.device.id,

      recipientDeviceId:
        recipientDevice.id,

      wrappedKey:
        envelope.wrappedKey,

      wrapNonce:
        envelope.wrapNonce,

      kdfSalt:
        envelope.kdfSalt,
    });

    envelopesStored += 1;
  }

  /**
   * Remove our transient raw-key reference as soon as distribution finishes.
   *
   * JavaScript does not provide guaranteed memory wiping, so this is not a
   * promise of physical RAM erasure. It simply avoids retaining the raw key in
   * application state longer than needed.
   */
  rawConversationKey.fill(0);

  return {
    conversationId,
    keyEpoch,
    localKeyCreated,

    participantCount:
      participants.length,

    recipientDeviceCount:
      recipientDevices.length,

    envelopesStored,
  };
}

/* ==========================================================================
   Envelope parsing
   ========================================================================== */

function parseEnvelope(
  value: unknown
): RemoteEnvelope | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.envelope_id !==
      "string" ||
    typeof value.key_epoch !==
      "number" ||
    typeof value.encryption_version !==
      "number" ||
    typeof value.recipient_device_id !==
      "string" ||
    typeof value.sender_device_id !==
      "string" ||
    typeof value.sender_user_id !==
      "string" ||
    typeof value.wrapped_key !==
      "string" ||
    typeof value.wrap_nonce !==
      "string" ||
    typeof value.kdf_salt !==
      "string" ||
    !isObject(
      value.sender_agreement_public_jwk
    ) ||
    typeof value.sender_device_fingerprint !==
      "string" ||
    typeof value.sender_device_signature !==
      "string" ||
    typeof value.sender_identity_key_version !==
      "number" ||
    !isObject(
      value.sender_identity_public_jwk
    ) ||
    typeof value.sender_identity_fingerprint !==
      "string" ||
    typeof value.sender_identity_algorithm !==
      "string" ||
    typeof value.created_at !==
      "string"
  ) {
    return null;
  }

  return {
    envelopeId:
      value.envelope_id,

    keyEpoch:
      value.key_epoch,

    encryptionVersion:
      value.encryption_version,

    recipientDeviceId:
      value.recipient_device_id,

    senderDeviceId:
      value.sender_device_id,

    senderUserId:
      value.sender_user_id,

    wrappedKey:
      value.wrapped_key,

    wrapNonce:
      value.wrap_nonce,

    kdfSalt:
      value.kdf_salt,

    senderAgreementPublicJwk:
      value.sender_agreement_public_jwk as JsonWebKey,

    senderDeviceFingerprint:
      value.sender_device_fingerprint,

    senderDeviceSignature:
      value.sender_device_signature,

    senderIdentityKeyVersion:
      value.sender_identity_key_version,

    senderIdentityPublicJwk:
      value.sender_identity_public_jwk as JsonWebKey,

    senderIdentityFingerprint:
      value.sender_identity_fingerprint,

    senderIdentityAlgorithm:
      value.sender_identity_algorithm,

    createdAt:
      value.created_at,
  };
}

async function getMyConversationEnvelopes(
  conversationId: string
): Promise<RemoteEnvelope[]> {
  const {
    data,
    error,
  } = await getSupabase().rpc(
    "get_my_conversation_key_envelopes",
    {
      target_conversation_id:
        conversationId,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not load encrypted conversation keys. ${error.message}`
    );
  }

  if (!Array.isArray(data)) {
    return [];
  }

  return data
    .map(
      parseEnvelope
    )
    .filter(
      (
        envelope
      ): envelope is RemoteEnvelope =>
        envelope !== null
    );
}

/* ==========================================================================
   Recipient key recovery
   ========================================================================== */

export async function ensureConversationKeyAvailable({
  userId,
  conversationId,
  keyEpoch = DEFAULT_KEY_EPOCH,
}: {
  userId: string;
  conversationId: string;
  keyEpoch?: number;
}): Promise<ConversationKeyRecoveryResult> {
  assertBrowserCrypto();

  const existing =
    await readConversationKeyRecord(
      userId,
      conversationId,
      keyEpoch
    );

  if (existing) {
    return {
      conversationId,
      keyEpoch,
      recovered: false,
      senderUserId: null,
      senderDeviceId: null,
    };
  }

  const localState =
    await getLocalE2EEPrivateState(
      userId
    );

  const localBundle =
    localState.publicBundle;

  const envelopes =
    await getMyConversationEnvelopes(
      conversationId
    );

  const envelope =
    envelopes.find(
      (candidate) =>
        candidate.keyEpoch ===
          keyEpoch &&
        candidate.encryptionVersion ===
          E2EE_VERSION &&
        candidate.recipientDeviceId ===
          localBundle.device.id
    );

  if (!envelope) {
    throw new Error(
      "This device has not received the encrypted conversation key yet."
    );
  }

  if (
    envelope.senderIdentityKeyVersion <=
    0
  ) {
    throw new Error(
      "WITHRA rejected an invalid sender identity-key version."
    );
  }

  await assertTrustedIdentity(
    envelope.senderUserId,
    envelope.senderIdentityFingerprint
  );

  const senderCertificateValid =
    await verifyDeviceCertificate({
      userId:
        envelope.senderUserId,

      deviceId:
        envelope.senderDeviceId,

      identityPublicJwk:
        envelope
          .senderIdentityPublicJwk,

      agreementPublicJwk:
        envelope
          .senderAgreementPublicJwk,

      signature:
        envelope
          .senderDeviceSignature,
    });

  if (!senderCertificateValid) {
    throw new Error(
      "WITHRA rejected the conversation-key envelope because the sender device signature is invalid."
    );
  }

  const salt =
    base64UrlToBytes(
      envelope.kdfSalt
    );

  const nonce =
    base64UrlToBytes(
      envelope.wrapNonce
    );

  const wrappedKey =
    base64UrlToBytes(
      envelope.wrappedKey
    );

  const wrappingKey =
    await deriveWrappingKey({
      privateAgreementKey:
        localState
          .agreementPrivateKey,

      remoteAgreementPublicJwk:
        envelope
          .senderAgreementPublicJwk,

      salt,

      conversationId,
      keyEpoch,

      senderDeviceId:
        envelope.senderDeviceId,

      recipientDeviceId:
        localBundle.device.id,
    });

  let rawKey: ArrayBuffer;

  try {
    rawKey =
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",

          iv:
            toArrayBuffer(
              nonce
            ),

          additionalData:
            envelopeAdditionalData({
              conversationId,
              keyEpoch,

              senderDeviceId:
                envelope
                  .senderDeviceId,

              recipientDeviceId:
                localBundle.device.id,
            }),

          tagLength: 128,
        },
        wrappingKey,
        toArrayBuffer(
          wrappedKey
        )
      );
  } catch {
    throw new Error(
      "WITHRA could not decrypt this device's conversation-key envelope."
    );
  }

  const rawBytes =
    new Uint8Array(rawKey);

  if (
    rawBytes.byteLength !== 32
  ) {
    throw new Error(
      "WITHRA recovered an invalid AES-256 conversation key."
    );
  }

  await saveConversationKeyLocally({
    userId,
    conversationId,
    keyEpoch,
    rawKey:
      rawBytes,
  });

  rawBytes.fill(0);

  return {
    conversationId,
    keyEpoch,
    recovered: true,

    senderUserId:
      envelope.senderUserId,

    senderDeviceId:
      envelope.senderDeviceId,
  };
}