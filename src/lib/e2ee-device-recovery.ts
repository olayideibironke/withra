/**
 * WITHRA E2EE recovered-device bootstrap.
 *
 * A browser that does not possess the original account identity private key
 * may recover through the account's identity-certified recovery authority.
 *
 * USER EXPERIENCE
 * ---------------
 *
 * No WITHRA device-link screen is required.
 *
 * The browser/OS may still display its native passkey / Windows Hello /
 * Face ID / PIN verification because the authenticator must confirm the user.
 *
 * SECURITY
 * --------
 *
 * Supabase never receives:
 *
 * - WebAuthn PRF output
 * - plaintext account recovery key
 * - plaintext recovery-authority private key
 * - device agreement private key
 *
 * The original account identity is NOT replaced.
 */

import {
  base64UrlToBytes,
  bytesToBase64Url,
  type LocalE2EEPublicBundle,
} from "@/lib/e2ee";

import {
  verifyRecoveryAuthoritySignature,
} from "@/lib/e2ee-recovery";

import {
  getSupabase,
} from "@/lib/supabase";

/* ==========================================================================
   Constants
   ========================================================================== */

const E2EE_VERSION = 1;
const IDENTITY_KEY_VERSION = 1;

const AGREEMENT_ALGORITHM =
  "ECDH-P256";

const RECOVERY_AUTHORITY_KEY_VERSION =
  1;

const CANONICAL_RP_ID =
  "withra.us";

const E2EE_DATABASE_NAME =
  "withra-e2ee-v1";

const E2EE_DATABASE_VERSION =
  1;

const E2EE_KEY_STORE =
  "keys";

const E2EE_META_STORE =
  "metadata";

const RECOVERY_DATABASE_NAME =
  "withra-e2ee-recovery-v1";

const RECOVERY_DATABASE_VERSION =
  1;

const RECOVERY_KEY_STORE =
  "keys";

const RECOVERY_META_STORE =
  "metadata";

const encoder =
  new TextEncoder();

/* ==========================================================================
   Public result
   ========================================================================== */

export type RecoveredE2EEDeviceResult =
  | {
      status: "ready";
      bundle:
        LocalE2EEPublicBundle;
    }
  | {
      status: "deferred";

      reason:
        | "not-configured"
        | "unsupported"
        | "credential-unavailable"
        | "user-deferred";
    };

/* ==========================================================================
   Remote state
   ========================================================================== */

type RemoteRecoveryAuthority = {
  userId: string;

  identityKeyVersion:
    number;

  identityPublicJwk:
    JsonWebKey;

  identityFingerprint:
    string;

  recoveryAuthorityKeyVersion:
    number;

  recoveryAuthorityPublicJwk:
    JsonWebKey;

  recoveryAuthorityFingerprint:
    string;

  recoveryAuthoritySignature:
    string;
};

type RemoteRecoveryVault = {
  recovery_version: number;

  authority_key_version:
    number;

  authority_fingerprint:
    string;

  encrypted_authority_private_jwk:
    string;

  authority_nonce:
    string;
};

type RemoteRecoveryCredential = {
  credential_id: string;
  prf_salt: string;

  wrapped_account_key:
    string;

  wrap_nonce: string;
};

/* ==========================================================================
   IndexedDB compatibility types
   ========================================================================== */

type VaultValueRecord<T> = {
  id: string;
  value: T;
};

type E2EEMetadata = {
  version: 1;
  userId: string;

  publicBundle:
    LocalE2EEPublicBundle;
};

type RecoveryMetadata = {
  version: 1;

  userId: string;

  credentialId: string;

  authorityFingerprint:
    string;

  createdAt: string;
};

/* ==========================================================================
   WebAuthn PRF types
   ========================================================================== */

type PRFValuesInput = {
  first: BufferSource;
};

type PRFExtensionInput = {
  eval?: PRFValuesInput;
};

type PRFExtensionOutput = {
  results?: {
    first?: BufferSource;
  };
};

type ExtensionInputsWithPRF =
  AuthenticationExtensionsClientInputs & {
    prf?: PRFExtensionInput;
  };

type ExtensionOutputsWithPRF =
  AuthenticationExtensionsClientOutputs & {
    prf?: PRFExtensionOutput;
  };

type RequestOptionsWithPRF =
  Omit<
    PublicKeyCredentialRequestOptions,
    "extensions"
  > & {
    extensions:
      ExtensionInputsWithPRF;
  };

/* ==========================================================================
   Environment
   ========================================================================== */

function isCanonicalOrigin(): boolean {
  if (
    typeof location ===
    "undefined"
  ) {
    return false;
  }

  const hostname =
    location.hostname
      .trim()
      .toLowerCase();

  return (
    hostname ===
      "withra.us" ||
    hostname ===
      "www.withra.us"
  );
}

function supportsRecovery(): boolean {
  return Boolean(
    typeof window !==
      "undefined" &&
      window.isSecureContext &&
      typeof PublicKeyCredential !==
        "undefined" &&
      navigator.credentials &&
      globalThis.crypto?.subtle &&
      globalThis.crypto
        ?.getRandomValues
  );
}

/* ==========================================================================
   Buffer helpers
   ========================================================================== */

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
  const value =
    new Uint8Array(
      length
    );

  crypto.getRandomValues(
    value
  );

  return value;
}

function bufferSourceToBytes(
  value: BufferSource
): Uint8Array<ArrayBuffer> {
  if (
    value instanceof
    ArrayBuffer
  ) {
    return new Uint8Array(
      value.slice(0)
    );
  }

  const source =
    new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength
    );

  const result =
    new Uint8Array(
      source.byteLength
    );

  result.set(source);

  return result;
}

/* ==========================================================================
   Canonical key helpers
   ========================================================================== */

function canonicalPublicJwk(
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
      "WITHRA received an incomplete public encryption key."
    );
  }

  return {
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
  };
}

async function fingerprintPublicKey(
  jwk: JsonWebKey
): Promise<string> {
  const serialized =
    JSON.stringify(
      canonicalPublicJwk(
        jwk
      )
    );

  const digest =
    await crypto.subtle.digest(
      "SHA-256",
      textToArrayBuffer(
        serialized
      )
    );

  return bytesToBase64Url(
    new Uint8Array(
      digest
    )
  );
}

/* ==========================================================================
   Device certificate
   ========================================================================== */

/**
 * This is intentionally byte-for-byte compatible with WITHRA's original
 * device certificate payload.
 *
 * The difference is WHO signs it:
 *
 *   original device -> account identity
 *   recovered device -> identity-certified recovery authority
 */
function deviceCertificateBytes({
  userId,
  deviceId,
  agreementPublicJwk,
}: {
  userId: string;

  deviceId: string;

  agreementPublicJwk:
    JsonWebKey;
}): ArrayBuffer {
  const publicJwk =
    canonicalPublicJwk(
      agreementPublicJwk
    );

  return textToArrayBuffer(
    JSON.stringify({
      version:
        E2EE_VERSION,

      userId,

      deviceId,

      identityKeyVersion:
        IDENTITY_KEY_VERSION,

      agreementAlgorithm:
        AGREEMENT_ALGORITHM,

      agreementPublicJwk: {
        kty:
          publicJwk.kty,

        crv:
          publicJwk.crv,

        x:
          publicJwk.x,

        y:
          publicJwk.y,
      },
    })
  );
}

async function signRecoveredDevice({
  authorityPrivateKey,
  userId,
  deviceId,
  agreementPublicJwk,
}: {
  authorityPrivateKey:
    CryptoKey;

  userId: string;

  deviceId: string;

  agreementPublicJwk:
    JsonWebKey;
}): Promise<string> {
  const signature =
    await crypto.subtle.sign(
      {
        name: "ECDSA",
        hash: "SHA-256",
      },

      authorityPrivateKey,

      deviceCertificateBytes({
        userId,
        deviceId,
        agreementPublicJwk,
      })
    );

  return bytesToBase64Url(
    new Uint8Array(
      signature
    )
  );
}

/* ==========================================================================
   AAD
   ========================================================================== */

function accountKeyAdditionalData({
  userId,
  credentialId,
}: {
  userId: string;
  credentialId: string;
}): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "account-recovery-key",
      userId,
      credentialId,
    ].join("|")
  );
}

function authorityAdditionalData({
  userId,
  authorityFingerprint,
}: {
  userId: string;

  authorityFingerprint:
    string;
}): ArrayBuffer {
  return textToArrayBuffer(
    [
      "WITHRA",
      "E2EE",
      "v1",
      "recovery-authority-private-key",
      userId,
      authorityFingerprint,
    ].join("|")
  );
}

/* ==========================================================================
   Remote parsing
   ========================================================================== */

function isObject(
  value: unknown
): value is Record<
  string,
  unknown
> {
  return (
    typeof value ===
      "object" &&
    value !== null &&
    !Array.isArray(
      value
    )
  );
}

function parseAuthority(
  value: unknown
): RemoteRecoveryAuthority | null {
  if (
    !isObject(value) ||
    typeof value.user_id !==
      "string" ||
    typeof value.identity_key_version !==
      "number" ||
    !isObject(
      value.identity_public_jwk
    ) ||
    typeof value.identity_fingerprint !==
      "string" ||
    typeof value.recovery_authority_key_version !==
      "number" ||
    !isObject(
      value.recovery_authority_public_jwk
    ) ||
    typeof value.recovery_authority_fingerprint !==
      "string" ||
    typeof value.recovery_authority_signature !==
      "string"
  ) {
    return null;
  }

  return {
    userId:
      value.user_id,

    identityKeyVersion:
      value.identity_key_version,

    identityPublicJwk:
      value.identity_public_jwk as JsonWebKey,

    identityFingerprint:
      value.identity_fingerprint,

    recoveryAuthorityKeyVersion:
      value.recovery_authority_key_version,

    recoveryAuthorityPublicJwk:
      value.recovery_authority_public_jwk as JsonWebKey,

    recoveryAuthorityFingerprint:
      value.recovery_authority_fingerprint,

    recoveryAuthoritySignature:
      value.recovery_authority_signature,
  };
}

/* ==========================================================================
   Remote recovery state
   ========================================================================== */

async function loadRemoteRecoveryState(): Promise<{
  authority:
    RemoteRecoveryAuthority | null;

  vault:
    RemoteRecoveryVault | null;

  credentials:
    RemoteRecoveryCredential[];
}> {
  const supabase =
    getSupabase();

  const [
    authorityResponse,
    vaultResponse,
    credentialsResponse,
  ] = await Promise.all([
    supabase.rpc(
      "get_my_e2ee_recovery_authority"
    ),

    supabase
      .from(
        "user_e2ee_recovery"
      )
      .select(
        [
          "recovery_version",
          "authority_key_version",
          "authority_fingerprint",
          "encrypted_authority_private_jwk",
          "authority_nonce",
        ].join(",")
      )
      .maybeSingle<
        RemoteRecoveryVault
      >(),

    supabase
      .from(
        "user_e2ee_recovery_credentials"
      )
      .select(
        [
          "credential_id",
          "prf_salt",
          "wrapped_account_key",
          "wrap_nonce",
        ].join(",")
      )
      .returns<
        RemoteRecoveryCredential[]
      >(),
  ]);

  if (
    authorityResponse.error
  ) {
    throw new Error(
      authorityResponse
        .error.message
    );
  }

  if (
    vaultResponse.error
  ) {
    throw new Error(
      vaultResponse
        .error.message
    );
  }

  if (
    credentialsResponse.error
  ) {
    throw new Error(
      credentialsResponse
        .error.message
    );
  }

  const rawAuthority =
    Array.isArray(
      authorityResponse.data
    )
      ? authorityResponse
          .data[0]
      : authorityResponse.data;

  return {
    authority:
      parseAuthority(
        rawAuthority
      ),

    vault:
      vaultResponse.data ??
      null,

    credentials:
      credentialsResponse.data ??
      [],
  };
}

/* ==========================================================================
   PRF
   ========================================================================== */

function readPrfResult(
  credential:
    PublicKeyCredential
): Uint8Array<ArrayBuffer> | null {
  const extensionResults =
    credential
      .getClientExtensionResults() as
      ExtensionOutputsWithPRF;

  const first =
    extensionResults
      .prf
      ?.results
      ?.first;

  if (!first) {
    return null;
  }

  const result =
    bufferSourceToBytes(
      first
    );

  if (
    result.byteLength !==
    32
  ) {
    throw new Error(
      "WITHRA received an invalid recovery secret."
    );
  }

  return result;
}

async function obtainPrfSecret({
  credentialId,
  prfSalt,
}: {
  credentialId: string;
  prfSalt: string;
}): Promise<
  Uint8Array<ArrayBuffer> | null
> {
  const credentialBytes =
    base64UrlToBytes(
      credentialId
    );

  const saltBytes =
    base64UrlToBytes(
      prfSalt
    );

  const publicKey:
    RequestOptionsWithPRF =
    {
      challenge:
        toArrayBuffer(
          randomBytes(32)
        ),

      rpId:
        CANONICAL_RP_ID,

      timeout:
        60_000,

      allowCredentials: [
        {
          type:
            "public-key",

          id:
            toArrayBuffer(
              credentialBytes
            ),
        },
      ],

      userVerification:
        "preferred",

      extensions: {
        prf: {
          eval: {
            first:
              toArrayBuffer(
                saltBytes
              ),
          },
        },
      },
    };

  try {
    const result =
      await navigator.credentials.get(
        {
          publicKey,
        } as CredentialRequestOptions
      );

    if (
      !(result instanceof
        PublicKeyCredential)
    ) {
      return null;
    }

    return readPrfResult(
      result
    );
  } catch (caught) {
    if (
      caught instanceof
        DOMException &&
      (
        caught.name ===
          "NotAllowedError" ||
        caught.name ===
          "AbortError" ||
        caught.name ===
          "NotSupportedError"
      )
    ) {
      return null;
    }

    throw caught;
  }
}

/* ==========================================================================
   Account-key recovery
   ========================================================================== */

async function deriveCredentialWrappingKey({
  userId,
  credentialId,
  prfOutput,
}: {
  userId: string;

  credentialId: string;

  prfOutput:
    Uint8Array<ArrayBuffer>;
}): Promise<CryptoKey> {
  const material =
    await crypto.subtle.importKey(
      "raw",

      toArrayBuffer(
        prfOutput
      ),

      "HKDF",

      false,

      [
        "deriveKey",
      ]
    );

  const salt =
    await crypto.subtle.digest(
      "SHA-256",

      textToArrayBuffer(
        "WITHRA|E2EE|v1|WebAuthn-PRF|account-recovery"
      )
    );

  const info =
    textToArrayBuffer(
      [
        "WITHRA",
        "E2EE",
        "v1",
        "credential-wrap",
        userId,
        credentialId,
      ].join("|")
    );

  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",

      salt,

      info,
    },

    material,

    {
      name: "AES-GCM",
      length: 256,
    },

    false,

    [
      "decrypt",
    ]
  );
}

async function recoverAccountKey({
  userId,
  credential,
  prfOutput,
}: {
  userId: string;

  credential:
    RemoteRecoveryCredential;

  prfOutput:
    Uint8Array<ArrayBuffer>;
}): Promise<{
  cryptoKey: CryptoKey;
  rawBytes:
    Uint8Array<ArrayBuffer>;
}> {
  const wrappingKey =
    await deriveCredentialWrappingKey({
      userId,

      credentialId:
        credential
          .credential_id,

      prfOutput,
    });

  const plaintext =
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            base64UrlToBytes(
              credential
                .wrap_nonce
            )
          ),

        additionalData:
          accountKeyAdditionalData({
            userId,

            credentialId:
              credential
                .credential_id,
          }),

        tagLength: 128,
      },

      wrappingKey,

      toArrayBuffer(
        base64UrlToBytes(
          credential
            .wrapped_account_key
        )
      )
    );

  const rawBytes =
    new Uint8Array(
      plaintext
    );

  if (
    rawBytes.byteLength !==
    32
  ) {
    rawBytes.fill(0);

    throw new Error(
      "WITHRA rejected an invalid recovered account key."
    );
  }

  const cryptoKey =
    await crypto.subtle.importKey(
      "raw",

      toArrayBuffer(
        rawBytes
      ),

      {
        name: "AES-GCM",
      },

      false,

      [
        "encrypt",
        "decrypt",
      ]
    );

  return {
    cryptoKey,
    rawBytes,
  };
}

/* ==========================================================================
   Recovery-authority private key
   ========================================================================== */

async function recoverAuthorityPrivateKey({
  userId,
  authorityFingerprint,
  accountRecoveryKey,
  vault,
}: {
  userId: string;

  authorityFingerprint:
    string;

  accountRecoveryKey:
    CryptoKey;

  vault:
    RemoteRecoveryVault;
}): Promise<CryptoKey> {
  const plaintext =
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            base64UrlToBytes(
              vault
                .authority_nonce
            )
          ),

        additionalData:
          authorityAdditionalData({
            userId,
            authorityFingerprint,
          }),

        tagLength: 128,
      },

      accountRecoveryKey,

      toArrayBuffer(
        base64UrlToBytes(
          vault
            .encrypted_authority_private_jwk
        )
      )
    );

  const json =
    new TextDecoder().decode(
      plaintext
    );

  let privateJwk:
    JsonWebKey;

  try {
    privateJwk =
      JSON.parse(
        json
      ) as JsonWebKey;
  } catch {
    throw new Error(
      "WITHRA could not decode the encrypted recovery authority."
    );
  }

  return crypto.subtle.importKey(
    "jwk",

    privateJwk,

    {
      name: "ECDSA",
      namedCurve: "P-256",
    },

    false,

    [
      "sign",
    ]
  );
}

/* ==========================================================================
   New recovered device
   ========================================================================== */

async function createRecoveredDeviceBundle({
  userId,
  authority,
  authorityPrivateKey,
}: {
  userId: string;

  authority:
    RemoteRecoveryAuthority;

  authorityPrivateKey:
    CryptoKey;
}): Promise<{
  bundle:
    LocalE2EEPublicBundle;

  agreementPrivateKey:
    CryptoKey;
}> {
  const agreementPair =
    await crypto.subtle.generateKey(
      {
        name: "ECDH",
        namedCurve: "P-256",
      },

      false,

      [
        "deriveBits",
        "deriveKey",
      ]
    ) as CryptoKeyPair;

  const agreementPublicJwk =
    await crypto.subtle.exportKey(
      "jwk",
      agreementPair.publicKey
    );

  const deviceFingerprint =
    await fingerprintPublicKey(
      agreementPublicJwk
    );

  const deviceId =
    crypto.randomUUID();

  const signature =
    await signRecoveredDevice({
      authorityPrivateKey,

      userId,

      deviceId,

      agreementPublicJwk,
    });

  const bundle:
    LocalE2EEPublicBundle =
    {
      version: 1,

      userId,

      identity: {
        keyVersion: 1,

        algorithm:
          "ECDSA-P256-SHA256",

        publicJwk:
          authority
            .identityPublicJwk,

        fingerprint:
          authority
            .identityFingerprint,
      },

      device: {
        id:
          deviceId,

        identityKeyVersion:
          1,

        agreementAlgorithm:
          "ECDH-P256",

        agreementPublicJwk,

        fingerprint:
          deviceFingerprint,

        signature,

        label:
          browserDeviceLabel(),

        createdAt:
          new Date().toISOString(),
      },
    };

  return {
    bundle,

    agreementPrivateKey:
      agreementPair.privateKey,
  };
}

/* ==========================================================================
   Existing WITHRA vault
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

function e2eeMetadataId(
  userId: string
): string {
  return `${userId}:metadata`;
}

function recoveryAccountKeyId(
  userId: string
): string {
  return `${userId}:account-recovery-key`;
}

function recoveryAuthorityKeyId(
  userId: string
): string {
  return `${userId}:recovery-authority-private`;
}

function recoveryMetadataId(
  userId: string
): string {
  return `${userId}:metadata`;
}

function openDatabase({
  name,
  version,
  stores,
}: {
  name: string;
  version: number;
  stores: string[];
}): Promise<IDBDatabase> {
  return new Promise(
    (
      resolve,
      reject
    ) => {
      const request =
        indexedDB.open(
          name,
          version
        );

      request.onerror =
        () => {
          reject(
            request.error ??
              new Error(
                "WITHRA could not open local encrypted storage."
              )
          );
        };

      request.onupgradeneeded =
        () => {
          const database =
            request.result;

          for (const store of
            stores) {
            if (
              !database.objectStoreNames.contains(
                store
              )
            ) {
              database.createObjectStore(
                store,
                {
                  keyPath:
                    "id",
                }
              );
            }
          }
        };

      request.onsuccess =
        () => {
          resolve(
            request.result
          );
        };
    }
  );
}

function transactionComplete(
  transaction:
    IDBTransaction
): Promise<void> {
  return new Promise(
    (
      resolve,
      reject
    ) => {
      transaction.oncomplete =
        () => {
          resolve();
        };

      transaction.onerror =
        () => {
          reject(
            transaction.error ??
              new Error(
                "WITHRA could not update local encrypted storage."
              )
          );
        };

      transaction.onabort =
        () => {
          reject(
            transaction.error ??
              new Error(
                "WITHRA encrypted storage update was cancelled."
              )
          );
        };
    }
  );
}

/**
 * Existing e2ee.ts expects both key records to exist.
 *
 * On a recovered browser the "identity-private" slot contains the
 * NON-EXTRACTABLE recovery-authority signing key rather than the unavailable
 * original account identity private key.
 *
 * The public bundle continues to contain the ORIGINAL account identity.
 *
 * Current messaging code uses the agreement private key for ECDH. The recovery
 * authority key is retained locally only so recovered-device state remains
 * complete and future recovery-signed device operations remain possible.
 */
async function saveRecoveredE2EEState({
  userId,
  authorityPrivateKey,
  agreementPrivateKey,
  bundle,
}: {
  userId: string;

  authorityPrivateKey:
    CryptoKey;

  agreementPrivateKey:
    CryptoKey;

  bundle:
    LocalE2EEPublicBundle;
}): Promise<void> {
  const database =
    await openDatabase({
      name:
        E2EE_DATABASE_NAME,

      version:
        E2EE_DATABASE_VERSION,

      stores: [
        E2EE_KEY_STORE,
        E2EE_META_STORE,
      ],
    });

  try {
    const transaction =
      database.transaction(
        [
          E2EE_KEY_STORE,
          E2EE_META_STORE,
        ],
        "readwrite"
      );

    const keyStore =
      transaction.objectStore(
        E2EE_KEY_STORE
      );

    const metadataStore =
      transaction.objectStore(
        E2EE_META_STORE
      );

    keyStore.put({
      id:
        identityPrivateKeyId(
          userId
        ),

      value:
        authorityPrivateKey,
    } satisfies VaultValueRecord<CryptoKey>);

    keyStore.put({
      id:
        agreementPrivateKeyId(
          userId
        ),

      value:
        agreementPrivateKey,
    } satisfies VaultValueRecord<CryptoKey>);

    metadataStore.put({
      id:
        e2eeMetadataId(
          userId
        ),

      value: {
        version: 1,
        userId,
        publicBundle:
          bundle,
      } satisfies E2EEMetadata,
    });

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Recovery-local vault
   ========================================================================== */

async function saveRecoveryLocalState({
  userId,
  credentialId,
  authorityFingerprint,
  accountRecoveryKey,
  authorityPrivateKey,
}: {
  userId: string;

  credentialId: string;

  authorityFingerprint:
    string;

  accountRecoveryKey:
    CryptoKey;

  authorityPrivateKey:
    CryptoKey;
}): Promise<void> {
  const database =
    await openDatabase({
      name:
        RECOVERY_DATABASE_NAME,

      version:
        RECOVERY_DATABASE_VERSION,

      stores: [
        RECOVERY_KEY_STORE,
        RECOVERY_META_STORE,
      ],
    });

  try {
    const transaction =
      database.transaction(
        [
          RECOVERY_KEY_STORE,
          RECOVERY_META_STORE,
        ],
        "readwrite"
      );

    const keys =
      transaction.objectStore(
        RECOVERY_KEY_STORE
      );

    const metadata =
      transaction.objectStore(
        RECOVERY_META_STORE
      );

    keys.put({
      id:
        recoveryAccountKeyId(
          userId
        ),

      value:
        accountRecoveryKey,
    } satisfies VaultValueRecord<CryptoKey>);

    keys.put({
      id:
        recoveryAuthorityKeyId(
          userId
        ),

      value:
        authorityPrivateKey,
    } satisfies VaultValueRecord<CryptoKey>);

    metadata.put({
      id:
        recoveryMetadataId(
          userId
        ),

      value: {
        version: 1,

        userId,

        credentialId,

        authorityFingerprint,

        createdAt:
          new Date()
            .toISOString(),
      } satisfies RecoveryMetadata,
    });

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Server registration
   ========================================================================== */

async function registerRecoveredDevice({
  bundle,
}: {
  bundle:
    LocalE2EEPublicBundle;
}): Promise<void> {
  const {
    error,
  } =
    await getSupabase().rpc(
      "register_my_recovered_e2ee_device",
      {
        target_device_id:
          bundle.device.id,

        target_agreement_public_jwk:
          bundle.device
            .agreementPublicJwk,

        target_device_fingerprint:
          bundle.device
            .fingerprint,

        target_device_signature:
          bundle.device
            .signature,

        target_device_label:
          bundle.device
            .label,

        target_recovery_authority_key_version:
          RECOVERY_AUTHORITY_KEY_VERSION,
      }
    );

  if (error) {
    throw new Error(
      error.message
    );
  }
}

/* ==========================================================================
   Main recovery
   ========================================================================== */

export async function recoverE2EEDevice({
  userId,
}: {
  userId: string;
}): Promise<RecoveredE2EEDeviceResult> {
  const cleanUserId =
    userId.trim();

  if (!cleanUserId) {
    throw new Error(
      "WITHRA requires a signed-in account before restoring encryption."
    );
  }

  if (
    !isCanonicalOrigin() ||
    !supportsRecovery()
  ) {
    return {
      status:
        "deferred",

      reason:
        "unsupported",
    };
  }

  const remote =
    await loadRemoteRecoveryState();

  const authority =
    remote.authority;

  const vault =
    remote.vault;

  if (
    !authority ||
    !vault ||
    remote.credentials
      .length === 0
  ) {
    return {
      status:
        "deferred",

      reason:
        "not-configured",
    };
  }

  if (
    authority.userId !==
    cleanUserId
  ) {
    throw new Error(
      "WITHRA rejected recovery state belonging to another account."
    );
  }

  if (
    authority
      .recoveryAuthorityKeyVersion !==
      RECOVERY_AUTHORITY_KEY_VERSION ||
    vault
      .authority_key_version !==
      RECOVERY_AUTHORITY_KEY_VERSION
  ) {
    throw new Error(
      "WITHRA rejected an unsupported recovery-authority version."
    );
  }

  if (
    vault
      .authority_fingerprint !==
    authority
      .recoveryAuthorityFingerprint
  ) {
    throw new Error(
      "WITHRA rejected inconsistent recovery-authority state."
    );
  }

  const authorityValid =
    await verifyRecoveryAuthoritySignature({
      userId:
        cleanUserId,

      identityKeyVersion:
        authority
          .identityKeyVersion,

      identityPublicJwk:
        authority
          .identityPublicJwk,

      authorityPublicJwk:
        authority
          .recoveryAuthorityPublicJwk,

      authorityFingerprint:
        authority
          .recoveryAuthorityFingerprint,

      signature:
        authority
          .recoveryAuthoritySignature,
    });

  if (!authorityValid) {
    throw new Error(
      "WITHRA rejected an invalid recovery authority."
    );
  }

  for (const credential of
    remote.credentials) {
    const prfOutput =
      await obtainPrfSecret({
        credentialId:
          credential
            .credential_id,

        prfSalt:
          credential
            .prf_salt,
      });

    if (!prfOutput) {
      continue;
    }

    let rawAccountKey:
      Uint8Array<ArrayBuffer> | null =
        null;

    try {
      const recoveredAccount =
        await recoverAccountKey({
          userId:
            cleanUserId,

          credential,

          prfOutput,
        });

      rawAccountKey =
        recoveredAccount
          .rawBytes;

      const authorityPrivateKey =
        await recoverAuthorityPrivateKey({
          userId:
            cleanUserId,

          authorityFingerprint:
            authority
              .recoveryAuthorityFingerprint,

          accountRecoveryKey:
            recoveredAccount
              .cryptoKey,

          vault,
        });

      const created =
        await createRecoveredDeviceBundle({
          userId:
            cleanUserId,

          authority,

          authorityPrivateKey,
        });

      /**
       * Server registration first.
       *
       * If registration fails, WITHRA does not make the new device appear
       * locally ready.
       */
      await registerRecoveredDevice({
        bundle:
          created.bundle,
      });

      await saveRecoveredE2EEState({
        userId:
          cleanUserId,

        authorityPrivateKey,

        agreementPrivateKey:
          created
            .agreementPrivateKey,

        bundle:
          created.bundle,
      });

      await saveRecoveryLocalState({
        userId:
          cleanUserId,

        credentialId:
          credential
            .credential_id,

        authorityFingerprint:
          authority
            .recoveryAuthorityFingerprint,

        accountRecoveryKey:
          recoveredAccount
            .cryptoKey,

        authorityPrivateKey,
      });

      const {
        error:
          touchError,
      } =
        await getSupabase().rpc(
          "touch_my_e2ee_recovery_credential",
          {
            target_credential_id:
              credential
                .credential_id,
          }
        );

      if (
        touchError &&
        process.env.NODE_ENV ===
          "development"
      ) {
        console.warn(
          "WITHRA could not update recovery-credential usage time:",
          touchError
        );
      }

      return {
        status:
          "ready",

        bundle:
          created.bundle,
      };
    } catch (caught) {
      /**
       * If the credential was successfully opened but its encrypted wrapper
       * does not validate, STOP rather than trying to hide corruption by
       * creating another account identity.
       */
      if (
        caught instanceof
          DOMException &&
        caught.name ===
          "OperationError"
      ) {
        throw new Error(
          "WITHRA could not validate this device's encrypted recovery material."
        );
      }

      throw caught;
    } finally {
      prfOutput.fill(0);

      rawAccountKey?.fill(
        0
      );
    }
  }

  return {
    status:
      "deferred",

    reason:
      "credential-unavailable",
  };
}

/* ==========================================================================
   Device label
   ========================================================================== */

function browserDeviceLabel(): string {
  if (
    typeof navigator ===
      "undefined"
  ) {
    return "Web browser";
  }

  const userAgent =
    navigator.userAgent;

  if (
    /Edg\//i.test(
      userAgent
    )
  ) {
    return "Microsoft Edge";
  }

  if (
    /Chrome\//i.test(
      userAgent
    ) &&
    !/Edg\//i.test(
      userAgent
    )
  ) {
    return "Google Chrome";
  }

  if (
    /Firefox\//i.test(
      userAgent
    )
  ) {
    return "Mozilla Firefox";
  }

  if (
    /Safari\//i.test(
      userAgent
    ) &&
    !/Chrome\//i.test(
      userAgent
    )
  ) {
    return "Safari";
  }

  return "Web browser";
}