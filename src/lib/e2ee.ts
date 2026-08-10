/**
 * WITHRA E2EE v1
 *
 * Browser-side cryptographic foundation.
 *
 * Owns:
 * - long-lived identity signing key
 * - per-device ECDH agreement key
 * - public-key fingerprints
 * - signed device certificates
 * - secure local persistence in IndexedDB
 *
 * SECURITY RULE:
 *
 * Private keys NEVER leave this device.
 *
 * Algorithms:
 * - Identity signing: ECDSA P-256 / SHA-256
 * - Device agreement: ECDH P-256
 * - Key derivation: HKDF / SHA-256
 * - Content encryption: AES-256-GCM
 */

const E2EE_VERSION = 1;
const IDENTITY_KEY_VERSION = 1;

const VAULT_DATABASE_NAME = "withra-e2ee-v1";
const VAULT_DATABASE_VERSION = 1;

const KEY_STORE = "keys";
const META_STORE = "metadata";

const IDENTITY_ALGORITHM = "ECDSA-P256-SHA256";
const AGREEMENT_ALGORITHM = "ECDH-P256";

const encoder = new TextEncoder();

const pendingInitializations = new Map<
  string,
  Promise<LocalE2EEPublicBundle>
>();

/* ==========================================================================
   Public types
   ========================================================================== */

export type LocalE2EEPublicBundle = {
  version: 1;

  userId: string;

  identity: {
    keyVersion: 1;
    algorithm: "ECDSA-P256-SHA256";
    publicJwk: JsonWebKey;
    fingerprint: string;
  };

  device: {
    id: string;
    identityKeyVersion: 1;
    agreementAlgorithm: "ECDH-P256";
    agreementPublicJwk: JsonWebKey;
    fingerprint: string;
    signature: string;
    label: string;
    createdAt: string;
  };
};

export type LocalE2EEPrivateState = {
  identityPrivateKey: CryptoKey;
  agreementPrivateKey: CryptoKey;
  publicBundle: LocalE2EEPublicBundle;
};

export type DeviceCertificatePayload = {
  version: 1;
  userId: string;
  deviceId: string;
  identityKeyVersion: 1;
  agreementAlgorithm: "ECDH-P256";

  agreementPublicJwk: {
    kty: string;
    crv: string;
    x: string;
    y: string;
  };
};

/* ==========================================================================
   IndexedDB records
   ========================================================================== */

type VaultValueRecord<T> = {
  id: string;
  value: T;
};

type LocalMetadataRecord = {
  version: 1;
  userId: string;
  publicBundle: LocalE2EEPublicBundle;
};

type LoadedLocalState = {
  identityPrivateKey: CryptoKey | null;
  agreementPrivateKey: CryptoKey | null;
  metadata: LocalMetadataRecord | null;
};

/* ==========================================================================
   Environment
   ========================================================================== */

function assertBrowserCrypto(): void {
  if (
    typeof window === "undefined" ||
    typeof indexedDB === "undefined"
  ) {
    throw new Error(
      "WITHRA encryption is only available in the browser."
    );
  }

  if (!window.isSecureContext) {
    throw new Error(
      "WITHRA encryption requires a secure browser context."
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

export function isE2EESupported(): boolean {
  if (
    typeof window === "undefined" ||
    typeof indexedDB === "undefined"
  ) {
    return false;
  }

  return Boolean(
    window.isSecureContext &&
      globalThis.crypto &&
      globalThis.crypto.subtle &&
      globalThis.crypto.getRandomValues
  );
}

/* ==========================================================================
   Buffer normalization
   ========================================================================== */

/**
 * Modern TypeScript distinguishes ArrayBuffer from ArrayBufferLike.
 *
 * Web Crypto requires BufferSource values that are definitely backed by a
 * normal ArrayBuffer. Creating a fresh Uint8Array guarantees that here and
 * avoids passing a possible SharedArrayBuffer into SubtleCrypto.
 */
function toArrayBuffer(
  bytes: Uint8Array
): ArrayBuffer {
  const copy = new Uint8Array(
    bytes.byteLength
  );

  copy.set(bytes);

  return copy.buffer;
}

function textToArrayBuffer(
  text: string
): ArrayBuffer {
  return toArrayBuffer(
    encoder.encode(text)
  );
}

/* ==========================================================================
   Vault identifiers
   ========================================================================== */

function identityPrivateKeyId(
  userId: string
): string {
  return `${userId}:identity-private`;
}

function agreementPrivateKeyId(
  userId: string
): string {
  return `${userId}:agreement-private`;
}

function metadataId(
  userId: string
): string {
  return `${userId}:metadata`;
}

/* ==========================================================================
   IndexedDB
   ========================================================================== */

function openVault(): Promise<IDBDatabase> {
  assertBrowserCrypto();

  return new Promise(
    (resolve, reject) => {
      const request =
        indexedDB.open(
          VAULT_DATABASE_NAME,
          VAULT_DATABASE_VERSION
        );

      request.onerror = () => {
        reject(
          request.error ??
            new Error(
              "WITHRA could not open the local encryption vault."
            )
        );
      };

      request.onupgradeneeded =
        () => {
          const database =
            request.result;

          if (
            !database.objectStoreNames.contains(
              KEY_STORE
            )
          ) {
            database.createObjectStore(
              KEY_STORE,
              {
                keyPath: "id",
              }
            );
          }

          if (
            !database.objectStoreNames.contains(
              META_STORE
            )
          ) {
            database.createObjectStore(
              META_STORE,
              {
                keyPath: "id",
              }
            );
          }
        };

      request.onsuccess = () => {
        resolve(request.result);
      };
    }
  );
}

function requestResult<T>(
  request: IDBRequest<T>
): Promise<T> {
  return new Promise(
    (resolve, reject) => {
      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        reject(
          request.error ??
            new Error(
              "WITHRA could not read the local encryption vault."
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
                "WITHRA could not update the local encryption vault."
              )
          );
        };

      transaction.onabort = () => {
        reject(
          transaction.error ??
            new Error(
              "WITHRA encryption vault update was cancelled."
            )
        );
      };
    }
  );
}

async function loadLocalState(
  userId: string
): Promise<LoadedLocalState> {
  const database =
    await openVault();

  try {
    const transaction =
      database.transaction(
        [
          KEY_STORE,
          META_STORE,
        ],
        "readonly"
      );

    const keyStore =
      transaction.objectStore(
        KEY_STORE
      );

    const metadataStore =
      transaction.objectStore(
        META_STORE
      );

    const [
      identityRecord,
      agreementRecord,
      metadataRecord,
    ] = await Promise.all([
      requestResult(
        keyStore.get(
          identityPrivateKeyId(
            userId
          )
        )
      ),

      requestResult(
        keyStore.get(
          agreementPrivateKeyId(
            userId
          )
        )
      ),

      requestResult(
        metadataStore.get(
          metadataId(userId)
        )
      ),
    ]);

    await transactionComplete(
      transaction
    );

    return {
      identityPrivateKey:
        (
          identityRecord as
            | VaultValueRecord<CryptoKey>
            | undefined
        )?.value ?? null,

      agreementPrivateKey:
        (
          agreementRecord as
            | VaultValueRecord<CryptoKey>
            | undefined
        )?.value ?? null,

      metadata:
        (
          metadataRecord as
            | VaultValueRecord<LocalMetadataRecord>
            | undefined
        )?.value ?? null,
    };
  } finally {
    database.close();
  }
}

async function saveLocalState(
  userId: string,
  identityPrivateKey: CryptoKey,
  agreementPrivateKey: CryptoKey,
  publicBundle: LocalE2EEPublicBundle
): Promise<void> {
  const database =
    await openVault();

  try {
    const transaction =
      database.transaction(
        [
          KEY_STORE,
          META_STORE,
        ],
        "readwrite"
      );

    const keyStore =
      transaction.objectStore(
        KEY_STORE
      );

    const metadataStore =
      transaction.objectStore(
        META_STORE
      );

    keyStore.put({
      id: identityPrivateKeyId(
        userId
      ),
      value: identityPrivateKey,
    } satisfies VaultValueRecord<CryptoKey>);

    keyStore.put({
      id: agreementPrivateKeyId(
        userId
      ),
      value: agreementPrivateKey,
    } satisfies VaultValueRecord<CryptoKey>);

    metadataStore.put({
      id: metadataId(userId),
      value: {
        version: E2EE_VERSION,
        userId,
        publicBundle,
      },
    } satisfies VaultValueRecord<LocalMetadataRecord>);

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Encoding
   ========================================================================== */

export function bytesToBase64Url(
  bytes: Uint8Array
): string {
  let binary = "";

  for (
    let index = 0;
    index < bytes.length;
    index += 1
  ) {
    binary +=
      String.fromCharCode(
        bytes[index]
      );
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlToBytes(
  value: string
): Uint8Array<ArrayBuffer> {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const paddingLength =
    (4 -
      (normalized.length % 4)) %
    4;

  const padded =
    normalized +
    "=".repeat(
      paddingLength
    );

  const binary = atob(padded);

  const bytes =
    new Uint8Array(
      binary.length
    );

  for (
    let index = 0;
    index < binary.length;
    index += 1
  ) {
    bytes[index] =
      binary.charCodeAt(
        index
      );
  }

  return bytes;
}

function arrayBufferToBase64Url(
  value: ArrayBuffer
): string {
  return bytesToBase64Url(
    new Uint8Array(value)
  );
}

/* ==========================================================================
   Public key normalization
   ========================================================================== */

function canonicalEcPublicJwk(
  jwk: JsonWebKey
): {
  kty: string;
  crv: string;
  x: string;
  y: string;
} {
  if (
    !jwk.kty ||
    !jwk.crv ||
    !jwk.x ||
    !jwk.y
  ) {
    throw new Error(
      "WITHRA received an incomplete elliptic-curve public key."
    );
  }

  return {
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
  };
}

function canonicalPublicKeyText(
  jwk: JsonWebKey
): string {
  return JSON.stringify(
    canonicalEcPublicJwk(jwk)
  );
}

async function fingerprintPublicKey(
  jwk: JsonWebKey
): Promise<string> {
  const digest =
    await crypto.subtle.digest(
      "SHA-256",
      textToArrayBuffer(
        canonicalPublicKeyText(
          jwk
        )
      )
    );

  return arrayBufferToBase64Url(
    digest
  );
}

/* ==========================================================================
   Device certificate
   ========================================================================== */

export function createDeviceCertificatePayload(
  userId: string,
  deviceId: string,
  agreementPublicJwk: JsonWebKey
): DeviceCertificatePayload {
  return {
    version: 1,
    userId,
    deviceId,
    identityKeyVersion: 1,
    agreementAlgorithm:
      AGREEMENT_ALGORITHM,

    agreementPublicJwk:
      canonicalEcPublicJwk(
        agreementPublicJwk
      ),
  };
}

function encodeDeviceCertificatePayload(
  payload: DeviceCertificatePayload
): ArrayBuffer {
  const serialized =
    JSON.stringify({
      version:
        payload.version,

      userId:
        payload.userId,

      deviceId:
        payload.deviceId,

      identityKeyVersion:
        payload.identityKeyVersion,

      agreementAlgorithm:
        payload.agreementAlgorithm,

      agreementPublicJwk: {
        kty:
          payload
            .agreementPublicJwk
            .kty,

        crv:
          payload
            .agreementPublicJwk
            .crv,

        x:
          payload
            .agreementPublicJwk
            .x,

        y:
          payload
            .agreementPublicJwk
            .y,
      },
    });

  return textToArrayBuffer(
    serialized
  );
}

async function signDeviceCertificate(
  identityPrivateKey: CryptoKey,
  payload: DeviceCertificatePayload
): Promise<string> {
  const signature =
    await crypto.subtle.sign(
      {
        name: "ECDSA",
        hash: "SHA-256",
      },
      identityPrivateKey,
      encodeDeviceCertificatePayload(
        payload
      )
    );

  return arrayBufferToBase64Url(
    signature
  );
}

/* ==========================================================================
   Local identity generation
   ========================================================================== */

async function createLocalIdentity(
  userId: string,
  deviceLabel: string
): Promise<LocalE2EEPrivateState> {
  assertBrowserCrypto();

  const identityPair =
    (await crypto.subtle.generateKey(
      {
        name: "ECDSA",
        namedCurve: "P-256",
      },
      false,
      [
        "sign",
        "verify",
      ]
    )) as CryptoKeyPair;

  const agreementPair =
    (await crypto.subtle.generateKey(
      {
        name: "ECDH",
        namedCurve: "P-256",
      },
      false,
      [
        "deriveBits",
        "deriveKey",
      ]
    )) as CryptoKeyPair;

  const [
    identityPublicJwk,
    agreementPublicJwk,
  ] = await Promise.all([
    crypto.subtle.exportKey(
      "jwk",
      identityPair.publicKey
    ),

    crypto.subtle.exportKey(
      "jwk",
      agreementPair.publicKey
    ),
  ]);

  const [
    identityFingerprint,
    deviceFingerprint,
  ] = await Promise.all([
    fingerprintPublicKey(
      identityPublicJwk
    ),

    fingerprintPublicKey(
      agreementPublicJwk
    ),
  ]);

  const deviceId =
    crypto.randomUUID();

  const devicePayload =
    createDeviceCertificatePayload(
      userId,
      deviceId,
      agreementPublicJwk
    );

  const deviceSignature =
    await signDeviceCertificate(
      identityPair.privateKey,
      devicePayload
    );

  const createdAt =
    new Date().toISOString();

  const publicBundle: LocalE2EEPublicBundle =
    {
      version: 1,

      userId,

      identity: {
        keyVersion:
          IDENTITY_KEY_VERSION,

        algorithm:
          IDENTITY_ALGORITHM,

        publicJwk:
          identityPublicJwk,

        fingerprint:
          identityFingerprint,
      },

      device: {
        id:
          deviceId,

        identityKeyVersion:
          IDENTITY_KEY_VERSION,

        agreementAlgorithm:
          AGREEMENT_ALGORITHM,

        agreementPublicJwk,

        fingerprint:
          deviceFingerprint,

        signature:
          deviceSignature,

        label:
          deviceLabel,

        createdAt,
      },
    };

  return {
    identityPrivateKey:
      identityPair.privateKey,

    agreementPrivateKey:
      agreementPair.privateKey,

    publicBundle,
  };
}

/* ==========================================================================
   Local state validation
   ========================================================================== */

function validateLoadedState(
  userId: string,
  state: LoadedLocalState
): LocalE2EEPrivateState | null {
  const hasIdentity =
    state.identityPrivateKey !==
    null;

  const hasAgreement =
    state.agreementPrivateKey !==
    null;

  const hasMetadata =
    state.metadata !== null;

  if (
    !hasIdentity &&
    !hasAgreement &&
    !hasMetadata
  ) {
    return null;
  }

  if (
    !hasIdentity ||
    !hasAgreement ||
    !hasMetadata
  ) {
    throw new Error(
      "WITHRA found incomplete local encryption keys. The vault will not be reset automatically."
    );
  }

  if (
    state.metadata!.userId !==
    userId
  ) {
    throw new Error(
      "WITHRA encryption vault identity mismatch."
    );
  }

  if (
    state.metadata!.version !==
      E2EE_VERSION ||
    state.metadata!.publicBundle
      .version !== E2EE_VERSION
  ) {
    throw new Error(
      "This WITHRA encryption vault uses an unsupported protocol version."
    );
  }

  if (
    state.identityPrivateKey!
      .extractable
  ) {
    throw new Error(
      "WITHRA rejected an extractable identity private key."
    );
  }

  if (
    state.agreementPrivateKey!
      .extractable
  ) {
    throw new Error(
      "WITHRA rejected an extractable agreement private key."
    );
  }

  return {
    identityPrivateKey:
      state.identityPrivateKey!,

    agreementPrivateKey:
      state.agreementPrivateKey!,

    publicBundle:
      state.metadata!
        .publicBundle,
  };
}

/* ==========================================================================
   Public local key API
   ========================================================================== */

export async function ensureLocalE2EEIdentity(
  userId: string,
  deviceLabel = "Web browser"
): Promise<LocalE2EEPublicBundle> {
  assertBrowserCrypto();

  const cleanUserId =
    userId.trim();

  if (!cleanUserId) {
    throw new Error(
      "A WITHRA user id is required to initialize encryption."
    );
  }

  const existingPending =
    pendingInitializations.get(
      cleanUserId
    );

  if (existingPending) {
    return existingPending;
  }

  const initialization =
    (async () => {
      const existingState =
        validateLoadedState(
          cleanUserId,
          await loadLocalState(
            cleanUserId
          )
        );

      if (existingState) {
        return existingState.publicBundle;
      }

      const created =
        await createLocalIdentity(
          cleanUserId,
          deviceLabel.trim() ||
            "Web browser"
        );

      await saveLocalState(
        cleanUserId,
        created.identityPrivateKey,
        created.agreementPrivateKey,
        created.publicBundle
      );

      return created.publicBundle;
    })();

  pendingInitializations.set(
    cleanUserId,
    initialization
  );

  try {
    return await initialization;
  } finally {
    pendingInitializations.delete(
      cleanUserId
    );
  }
}

export async function getLocalE2EEPublicBundle(
  userId: string
): Promise<LocalE2EEPublicBundle | null> {
  assertBrowserCrypto();

  const state =
    validateLoadedState(
      userId,
      await loadLocalState(
        userId
      )
    );

  return (
    state?.publicBundle ??
    null
  );
}

export async function getLocalE2EEPrivateState(
  userId: string
): Promise<LocalE2EEPrivateState> {
  assertBrowserCrypto();

  const state =
    validateLoadedState(
      userId,
      await loadLocalState(
        userId
      )
    );

  if (!state) {
    throw new Error(
      "WITHRA encryption has not been initialized on this device."
    );
  }

  return state;
}

/* ==========================================================================
   Remote public key imports
   ========================================================================== */

export async function importIdentityVerificationKey(
  publicJwk: JsonWebKey
): Promise<CryptoKey> {
  assertBrowserCrypto();

  return crypto.subtle.importKey(
    "jwk",
    publicJwk,
    {
      name: "ECDSA",
      namedCurve: "P-256",
    },
    false,
    [
      "verify",
    ]
  );
}

export async function importAgreementPublicKey(
  publicJwk: JsonWebKey
): Promise<CryptoKey> {
  assertBrowserCrypto();

  return crypto.subtle.importKey(
    "jwk",
    publicJwk,
    {
      name: "ECDH",
      namedCurve: "P-256",
    },
    false,
    []
  );
}

/* ==========================================================================
   Device certificate verification
   ========================================================================== */

export async function verifyDeviceCertificate({
  userId,
  deviceId,
  identityPublicJwk,
  agreementPublicJwk,
  signature,
}: {
  userId: string;
  deviceId: string;
  identityPublicJwk: JsonWebKey;
  agreementPublicJwk: JsonWebKey;
  signature: string;
}): Promise<boolean> {
  assertBrowserCrypto();

  const identityKey =
    await importIdentityVerificationKey(
      identityPublicJwk
    );

  const payload =
    createDeviceCertificatePayload(
      userId,
      deviceId,
      agreementPublicJwk
    );

  const signatureBytes =
    base64UrlToBytes(
      signature
    );

  return crypto.subtle.verify(
    {
      name: "ECDSA",
      hash: "SHA-256",
    },
    identityKey,
    toArrayBuffer(
      signatureBytes
    ),
    encodeDeviceCertificatePayload(
      payload
    )
  );
}

/* ==========================================================================
   Fingerprint display
   ========================================================================== */

export function formatE2EEFingerprint(
  fingerprint: string
): string {
  const compact =
    fingerprint
      .replace(
        /[^A-Za-z0-9]/g,
        ""
      )
      .toUpperCase();

  return (
    compact
      .match(/.{1,4}/g)
      ?.join(" ") ??
    compact
  );
}

/* ==========================================================================
   Protocol constants
   ========================================================================== */

export const WITHRA_E2EE_VERSION =
  E2EE_VERSION;

export const WITHRA_IDENTITY_KEY_VERSION =
  IDENTITY_KEY_VERSION;

export const WITHRA_IDENTITY_ALGORITHM =
  IDENTITY_ALGORITHM;

export const WITHRA_AGREEMENT_ALGORITHM =
  AGREEMENT_ALGORITHM;