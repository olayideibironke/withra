/**
 * WITHRA E2EE recovery.
 *
 * Recovery architecture:
 *
 * original non-extractable WITHRA identity
 *                |
 *                | signs once
 *                v
 *       recovery authority
 *                |
 *                | private key encrypted with
 *                | random account recovery key
 *                v
 *       encrypted Supabase vault
 *
 * account recovery key
 *                |
 *                | wrapped by key derived from
 *                | WebAuthn PRF output
 *                v
 *       encrypted credential wrapper
 *
 * SECURITY RULES
 * --------------
 *
 * Supabase never receives:
 *
 * - original WITHRA identity private key
 * - plaintext recovery-authority private key
 * - WebAuthn PRF output
 * - plaintext account recovery key
 * - plaintext conversation keys
 *
 * The original WITHRA identity remains non-extractable.
 */

import {
  base64UrlToBytes,
  bytesToBase64Url,
  getLocalE2EEPrivateState,
} from "@/lib/e2ee";

import {
  getSupabase,
} from "@/lib/supabase";

/* ==========================================================================
   Constants
   ========================================================================== */

const RECOVERY_VERSION = 1;
const RECOVERY_AUTHORITY_KEY_VERSION = 1;

const RECOVERY_DATABASE_NAME =
  "withra-e2ee-recovery-v1";

const RECOVERY_DATABASE_VERSION = 1;

const RECOVERY_KEY_STORE =
  "keys";

const RECOVERY_META_STORE =
  "metadata";

const AUTHORITY_ALGORITHM =
  "ECDSA-P256-SHA256";

const CANONICAL_RP_ID =
  "withra.us";

const encoder =
  new TextEncoder();

/* ==========================================================================
   Public types
   ========================================================================== */

export type E2EERecoveryProvisioningResult =
  | {
      status: "ready";
      created: boolean;
      credentialId:
        string | null;
      authorityFingerprint:
        string;
    }
  | {
      status: "deferred";
      created: false;
      reason:
        | "non-production-origin"
        | "unsupported"
        | "conditional-unavailable"
        | "user-deferred";
    };

export type E2EERecoveryProvisioningMode =
  | "quiet"
  | "interactive";

/* ==========================================================================
   Remote types
   ========================================================================== */

type RemoteRecoveryAuthority = {
  userId: string;

  identityKeyVersion: number;
  identityPublicJwk: JsonWebKey;
  identityFingerprint: string;
  identityAlgorithm: string;

  recoveryAuthorityKeyVersion:
    number | null;

  recoveryAuthorityPublicJwk:
    JsonWebKey | null;

  recoveryAuthorityFingerprint:
    string | null;

  recoveryAuthoritySignature:
    string | null;

  recoveryEnabledAt:
    string | null;
};

type RemoteRecoveryVault = {
  recovery_version: number;

  authority_key_version:
    number | null;

  authority_fingerprint:
    string | null;

  encrypted_authority_private_jwk:
    string | null;

  authority_nonce:
    string | null;
};

type RemoteRecoveryCredential = {
  credential_id: string;
  prf_salt: string;
  wrapped_account_key: string;
  wrap_nonce: string;
};

/* ==========================================================================
   Local recovery records
   ========================================================================== */

type RecoveryKeyRecord = {
  id: string;
  value: CryptoKey;
};

type RecoveryMetadata = {
  version: 1;
  userId: string;

  credentialId: string;

  authorityFingerprint:
    string;

  createdAt: string;
};

type RecoveryMetadataRecord = {
  id: string;
  value: RecoveryMetadata;
};

/* ==========================================================================
   WebAuthn PRF types
   ========================================================================== */

type PRFValuesInput = {
  first: BufferSource;
};

type PRFExtensionInput = {
  eval?: PRFValuesInput;

  evalByCredential?: Record<
    string,
    PRFValuesInput
  >;
};

type PRFExtensionOutput = {
  enabled?: boolean;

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

type CreationOptionsWithPRF =
  Omit<
    PublicKeyCredentialCreationOptions,
    "extensions"
  > & {
    extensions:
      ExtensionInputsWithPRF;
  };

type RequestOptionsWithPRF =
  Omit<
    PublicKeyCredentialRequestOptions,
    "extensions"
  > & {
    extensions:
      ExtensionInputsWithPRF;
  };

type PublicKeyCredentialConstructorV3 =
  typeof PublicKeyCredential & {
    getClientCapabilities?: () =>
      Promise<
        Record<
          string,
          boolean
        >
      >;
  };

/* ==========================================================================
   Authority certificate
   ========================================================================== */

type RecoveryAuthorityCertificate =
  {
    version: 1;

    purpose:
      "WITHRA-E2EE-recovery-authority";

    userId: string;

    identityKeyVersion: number;

    recoveryAuthorityKeyVersion: 1;

    algorithm:
      "ECDSA-P256-SHA256";

    publicJwk: {
      kty: string;
      crv: string;
      x: string;
      y: string;
    };

    fingerprint: string;
  };

/* ==========================================================================
   Browser assertions
   ========================================================================== */

function assertBrowser(): void {
  if (
    typeof window ===
      "undefined" ||
    typeof navigator ===
      "undefined"
  ) {
    throw new Error(
      "WITHRA recovery is only available in a browser."
    );
  }

  if (
    !window.isSecureContext
  ) {
    throw new Error(
      "WITHRA recovery requires a secure browser context."
    );
  }

  if (
    !globalThis.crypto ||
    !crypto.subtle ||
    !crypto.getRandomValues
  ) {
    throw new Error(
      "This browser does not provide the cryptography required by WITHRA recovery."
    );
  }
}

export function supportsE2EERecovery(): boolean {
  return Boolean(
    typeof window !==
      "undefined" &&
      window.isSecureContext &&
      typeof PublicKeyCredential !==
        "undefined" &&
      navigator.credentials &&
      globalThis.crypto?.subtle
  );
}

function isCanonicalProductionOrigin(): boolean {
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

function randomBytes(
  length: number
): Uint8Array<ArrayBuffer> {
  const bytes =
    new Uint8Array(
      length
    );

  crypto.getRandomValues(
    bytes
  );

  return bytes;
}

/* ==========================================================================
   Canonical public keys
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
      "WITHRA received an incomplete recovery public key."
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
  const canonical =
    JSON.stringify(
      canonicalEcPublicJwk(
        jwk
      )
    );

  const digest =
    await crypto.subtle.digest(
      "SHA-256",
      textToArrayBuffer(
        canonical
      )
    );

  return bytesToBase64Url(
    new Uint8Array(
      digest
    )
  );
}

/* ==========================================================================
   Recovery-authority signing
   ========================================================================== */

function authorityCertificatePayload({
  userId,
  identityKeyVersion,
  authorityPublicJwk,
  authorityFingerprint,
}: {
  userId: string;
  identityKeyVersion: number;
  authorityPublicJwk:
    JsonWebKey;
  authorityFingerprint:
    string;
}): RecoveryAuthorityCertificate {
  return {
    version: 1,

    purpose:
      "WITHRA-E2EE-recovery-authority",

    userId,

    identityKeyVersion,

    recoveryAuthorityKeyVersion:
      RECOVERY_AUTHORITY_KEY_VERSION,

    algorithm:
      AUTHORITY_ALGORITHM,

    publicJwk:
      canonicalEcPublicJwk(
        authorityPublicJwk
      ),

    fingerprint:
      authorityFingerprint,
  };
}

function encodeAuthorityCertificate(
  certificate:
    RecoveryAuthorityCertificate
): ArrayBuffer {
  return textToArrayBuffer(
    JSON.stringify({
      version:
        certificate.version,

      purpose:
        certificate.purpose,

      userId:
        certificate.userId,

      identityKeyVersion:
        certificate.identityKeyVersion,

      recoveryAuthorityKeyVersion:
        certificate
          .recoveryAuthorityKeyVersion,

      algorithm:
        certificate.algorithm,

      publicJwk: {
        kty:
          certificate
            .publicJwk.kty,

        crv:
          certificate
            .publicJwk.crv,

        x:
          certificate
            .publicJwk.x,

        y:
          certificate
            .publicJwk.y,
      },

      fingerprint:
        certificate.fingerprint,
    })
  );
}

async function signRecoveryAuthority({
  identityPrivateKey,
  certificate,
}: {
  identityPrivateKey:
    CryptoKey;

  certificate:
    RecoveryAuthorityCertificate;
}): Promise<string> {
  const signature =
    await crypto.subtle.sign(
      {
        name: "ECDSA",
        hash: "SHA-256",
      },

      identityPrivateKey,

      encodeAuthorityCertificate(
        certificate
      )
    );

  return bytesToBase64Url(
    new Uint8Array(
      signature
    )
  );
}

/* ==========================================================================
   Recovery encryption
   ========================================================================== */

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

async function importAccountRecoveryKey(
  rawKey:
    Uint8Array<ArrayBuffer>
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(
      rawKey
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
}

async function encryptAuthorityPrivateJwk({
  userId,
  authorityFingerprint,
  privateJwk,
  accountRecoveryKey,
}: {
  userId: string;

  authorityFingerprint:
    string;

  privateJwk: JsonWebKey;

  accountRecoveryKey:
    CryptoKey;
}): Promise<{
  ciphertext: string;
  nonce: string;
}> {
  const nonce =
    randomBytes(12);

  const plaintext =
    textToArrayBuffer(
      JSON.stringify(
        privateJwk
      )
    );

  const ciphertext =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            nonce
          ),

        additionalData:
          authorityAdditionalData({
            userId,
            authorityFingerprint,
          }),

        tagLength: 128,
      },

      accountRecoveryKey,

      plaintext
    );

  return {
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
   PRF key derivation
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
      "encrypt",
      "decrypt",
    ]
  );
}

async function wrapAccountRecoveryKey({
  userId,
  credentialId,
  rawAccountKey,
  credentialWrappingKey,
}: {
  userId: string;

  credentialId: string;

  rawAccountKey:
    Uint8Array<ArrayBuffer>;

  credentialWrappingKey:
    CryptoKey;
}): Promise<{
  ciphertext: string;
  nonce: string;
}> {
  const nonce =
    randomBytes(12);

  const ciphertext =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",

        iv:
          toArrayBuffer(
            nonce
          ),

        additionalData:
          accountKeyAdditionalData({
            userId,
            credentialId,
          }),

        tagLength: 128,
      },

      credentialWrappingKey,

      toArrayBuffer(
        rawAccountKey
      )
    );

  return {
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
   Local IndexedDB vault
   ========================================================================== */

function accountRecoveryKeyId(
  userId: string
): string {
  return `${userId}:account-recovery-key`;
}

function authorityPrivateKeyId(
  userId: string
): string {
  return `${userId}:recovery-authority-private`;
}

function recoveryMetadataId(
  userId: string
): string {
  return `${userId}:metadata`;
}

function openRecoveryDatabase(): Promise<IDBDatabase> {
  assertBrowser();

  return new Promise(
    (
      resolve,
      reject
    ) => {
      const request =
        indexedDB.open(
          RECOVERY_DATABASE_NAME,
          RECOVERY_DATABASE_VERSION
        );

      request.onerror =
        () => {
          reject(
            request.error ??
              new Error(
                "WITHRA could not open the local recovery vault."
              )
          );
        };

      request.onupgradeneeded =
        () => {
          const database =
            request.result;

          if (
            !database.objectStoreNames.contains(
              RECOVERY_KEY_STORE
            )
          ) {
            database.createObjectStore(
              RECOVERY_KEY_STORE,
              {
                keyPath: "id",
              }
            );
          }

          if (
            !database.objectStoreNames.contains(
              RECOVERY_META_STORE
            )
          ) {
            database.createObjectStore(
              RECOVERY_META_STORE,
              {
                keyPath: "id",
              }
            );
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
                "WITHRA could not update the local recovery vault."
              )
          );
        };

      transaction.onabort =
        () => {
          reject(
            transaction.error ??
              new Error(
                "WITHRA recovery-vault update was cancelled."
              )
          );
        };
    }
  );
}

async function saveLocalRecoveryState({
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
    await openRecoveryDatabase();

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
        accountRecoveryKeyId(
          userId
        ),

      value:
        accountRecoveryKey,
    } satisfies RecoveryKeyRecord);

    keys.put({
      id:
        authorityPrivateKeyId(
          userId
        ),

      value:
        authorityPrivateKey,
    } satisfies RecoveryKeyRecord);

    metadata.put({
      id:
        recoveryMetadataId(
          userId
        ),

      value: {
        version:
          RECOVERY_VERSION,

        userId,

        credentialId,

        authorityFingerprint,

        createdAt:
          new Date().toISOString(),
      },
    } satisfies RecoveryMetadataRecord);

    await transactionComplete(
      transaction
    );
  } finally {
    database.close();
  }
}

/* ==========================================================================
   Remote recovery state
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

function parseRecoveryAuthority(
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
    typeof value.identity_algorithm !==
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

    identityAlgorithm:
      value.identity_algorithm,

    recoveryAuthorityKeyVersion:
      typeof value.recovery_authority_key_version ===
      "number"
        ? value.recovery_authority_key_version
        : null,

    recoveryAuthorityPublicJwk:
      isObject(
        value.recovery_authority_public_jwk
      )
        ? value.recovery_authority_public_jwk as JsonWebKey
        : null,

    recoveryAuthorityFingerprint:
      typeof value.recovery_authority_fingerprint ===
      "string"
        ? value.recovery_authority_fingerprint
        : null,

    recoveryAuthoritySignature:
      typeof value.recovery_authority_signature ===
      "string"
        ? value.recovery_authority_signature
        : null,

    recoveryEnabledAt:
      typeof value.recovery_enabled_at ===
      "string"
        ? value.recovery_enabled_at
        : null,
  };
}

async function getRemoteRecoveryState(): Promise<{
  authority:
    RemoteRecoveryAuthority;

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
      `WITHRA could not read the recovery authority. ${authorityResponse.error.message}`
    );
  }

  if (
    vaultResponse.error
  ) {
    throw new Error(
      `WITHRA could not read the encrypted recovery vault. ${vaultResponse.error.message}`
    );
  }

  if (
    credentialsResponse.error
  ) {
    throw new Error(
      `WITHRA could not read recovery credentials. ${credentialsResponse.error.message}`
    );
  }

  const authorityData =
    Array.isArray(
      authorityResponse.data
    )
      ? authorityResponse
          .data[0]
      : authorityResponse.data;

  const authority =
    parseRecoveryAuthority(
      authorityData
    );

  if (!authority) {
    throw new Error(
      "WITHRA could not confirm the account encryption identity before recovery setup."
    );
  }

  return {
    authority,

    vault:
      vaultResponse.data ??
      null,

    credentials:
      credentialsResponse.data ??
      [],
  };
}

/* ==========================================================================
   Existing recovery validation
   ========================================================================== */

function validateExistingRecovery({
  authority,
  vault,
  credentials,
}: {
  authority:
    RemoteRecoveryAuthority;

  vault:
    RemoteRecoveryVault | null;

  credentials:
    RemoteRecoveryCredential[];
}):
  | {
      configured: false;
    }
  | {
      configured: true;
      fingerprint: string;
      credentialId: string;
    } {
  const hasAuthority =
    Boolean(
      authority
        .recoveryAuthorityFingerprint
    );

  const hasVault =
    vault !== null;

  const hasCredential =
    credentials.length > 0;

  if (
    !hasAuthority &&
    !hasVault &&
    !hasCredential
  ) {
    return {
      configured: false,
    };
  }

  if (
    !hasAuthority ||
    !authority
      .recoveryAuthorityPublicJwk ||
    !authority
      .recoveryAuthoritySignature ||
    !authority
      .recoveryAuthorityKeyVersion ||
    !hasVault ||
    !vault
      .authority_fingerprint ||
    !vault
      .encrypted_authority_private_jwk ||
    !vault
      .authority_nonce ||
    !hasCredential
  ) {
    throw new Error(
      "WITHRA found incomplete encrypted recovery state. Recovery provisioning was stopped rather than replacing it."
    );
  }

  if (
    vault.authority_fingerprint !==
    authority
      .recoveryAuthorityFingerprint
  ) {
    throw new Error(
      "WITHRA recovery-authority fingerprints do not match."
    );
  }

  return {
    configured: true,

    fingerprint:
      authority
        .recoveryAuthorityFingerprint,

    credentialId:
      credentials[0]
        .credential_id,
  };
}

/* ==========================================================================
   WebAuthn support
   ========================================================================== */

async function supportsConditionalCreate(): Promise<boolean> {
  const constructor =
    PublicKeyCredential as
      PublicKeyCredentialConstructorV3;

  if (
    typeof constructor
      .getClientCapabilities !==
    "function"
  ) {
    return false;
  }

  try {
    const capabilities =
      await constructor
        .getClientCapabilities();

    return Boolean(
      capabilities
        .conditionalCreate
    );
  } catch {
    return false;
  }
}

async function userHandle(
  userId: string
): Promise<ArrayBuffer> {
  const digest =
    await crypto.subtle.digest(
      "SHA-256",
      textToArrayBuffer(
        userId
      )
    );

  return digest;
}

function readPrfResult(
  credential:
    PublicKeyCredential
): Uint8Array<ArrayBuffer> | null {
  const extensions =
    credential
      .getClientExtensionResults() as
      ExtensionOutputsWithPRF;

  const first =
    extensions.prf
      ?.results?.first;

  if (!first) {
    return null;
  }

  const bytes =
    bufferSourceToBytes(
      first
    );

  if (
    bytes.byteLength !==
    32
  ) {
    throw new Error(
      "WITHRA received an invalid WebAuthn recovery secret."
    );
  }

  return bytes;
}

async function getPrfResultByAssertion({
  credential,
  prfSalt,
}: {
  credential:
    PublicKeyCredential;

  prfSalt:
    Uint8Array<ArrayBuffer>;
}): Promise<
  Uint8Array<ArrayBuffer>
> {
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
            credential.rawId,
        },
      ],

      userVerification:
        "preferred",

      extensions: {
        prf: {
          eval: {
            first:
              toArrayBuffer(
                prfSalt
              ),
          },
        },
      },
    };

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
    throw new Error(
      "WITHRA could not confirm the recovery credential."
    );
  }

  const prfResult =
    readPrfResult(
      result
    );

  if (!prfResult) {
    throw new Error(
      "This authenticator did not provide the recovery secret required by WITHRA."
    );
  }

  return prfResult;
}

async function createRecoveryCredential({
  userId,
  mode,
}: {
  userId: string;

  mode:
    E2EERecoveryProvisioningMode;
}): Promise<
  | {
      status: "created";

      credential:
        PublicKeyCredential;

      credentialId:
        string;

      prfSalt:
        Uint8Array<ArrayBuffer>;

      prfResult:
        Uint8Array<ArrayBuffer>;
    }
  | {
      status: "deferred";

      reason:
        | "conditional-unavailable"
        | "user-deferred";
    }
> {
  if (
    mode === "quiet" &&
    !(await supportsConditionalCreate())
  ) {
    return {
      status: "deferred",
      reason:
        "conditional-unavailable",
    };
  }

  const {
    data: authData,
    error: authError,
  } =
    await getSupabase()
      .auth.getUser();

  if (
    authError ||
    !authData.user
  ) {
    throw new Error(
      "WITHRA could not confirm the signed-in account before recovery setup."
    );
  }

  const accountLabel =
    authData.user.email ??
    "WITHRA account";

  const prfSalt =
    randomBytes(32);

  const publicKey:
    CreationOptionsWithPRF =
    {
      challenge:
        toArrayBuffer(
          randomBytes(32)
        ),

      rp: {
        id:
          CANONICAL_RP_ID,

        name:
          "WITHRA",
      },

      user: {
        id:
          await userHandle(
            userId
          ),

        name:
          accountLabel,

        displayName:
          accountLabel,
      },

      pubKeyCredParams: [
        {
          type:
            "public-key",

          alg: -7,
        },
      ],

      timeout:
        60_000,

      attestation:
        "none",

      authenticatorSelection:
        {
          residentKey:
            "preferred",

          userVerification:
            "preferred",
        },

      extensions: {
        prf: {
          eval: {
            first:
              toArrayBuffer(
                prfSalt
              ),
          },
        },
      },
    };

  try {
    const result =
      await navigator.credentials.create(
        {
          publicKey,

          ...(mode ===
          "quiet"
            ? {
                mediation:
                  "conditional",
              }
            : {}),
        } as CredentialCreationOptions
      );

    if (
      !(result instanceof
        PublicKeyCredential)
    ) {
      return {
        status:
          "deferred",

        reason:
          "user-deferred",
      };
    }

    const credentialId =
      bytesToBase64Url(
        new Uint8Array(
          result.rawId
        )
      );

    let prfResult =
      readPrfResult(
        result
      );

    if (!prfResult) {
      /**
       * WebAuthn explicitly permits PRF output to be unavailable during
       * credential creation. In that case an assertion is required to obtain
       * it.
       */
      prfResult =
        await getPrfResultByAssertion({
          credential:
            result,

          prfSalt,
        });
    }

    return {
      status:
        "created",

      credential:
        result,

      credentialId,

      prfSalt,

      prfResult,
    };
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
      return {
        status:
          "deferred",

        reason:
          "user-deferred",
      };
    }

    throw caught;
  }
}

/* ==========================================================================
   Provisioning
   ========================================================================== */

export async function provisionE2EERecovery({
  userId,
  mode = "quiet",
}: {
  userId: string;

  mode?:
    E2EERecoveryProvisioningMode;
}): Promise<E2EERecoveryProvisioningResult> {
  assertBrowser();

  const cleanUserId =
    userId.trim();

  if (!cleanUserId) {
    throw new Error(
      "WITHRA requires a user before configuring encrypted recovery."
    );
  }

  if (
    !isCanonicalProductionOrigin()
  ) {
    return {
      status:
        "deferred",

      created: false,

      reason:
        "non-production-origin",
    };
  }

  if (
    !supportsE2EERecovery()
  ) {
    return {
      status:
        "deferred",

      created: false,

      reason:
        "unsupported",
    };
  }

  const remote =
    await getRemoteRecoveryState();

  const existing =
    validateExistingRecovery(
      remote
    );

  if (
    existing.configured
  ) {
    return {
      status: "ready",

      created: false,

      credentialId:
        existing.credentialId,

      authorityFingerprint:
        existing.fingerprint,
    };
  }

  /**
   * Recovery can only be provisioned by a browser that already owns the real
   * original identity private key.
   */
  const localState =
    await getLocalE2EEPrivateState(
      cleanUserId
    );

  const localBundle =
    localState.publicBundle;

  if (
    localBundle.identity
      .fingerprint !==
    remote.authority
      .identityFingerprint
  ) {
    throw new Error(
      "WITHRA will not configure recovery because this browser does not own the registered account identity."
    );
  }

  const credentialResult =
    await createRecoveryCredential({
      userId:
        cleanUserId,

      mode,
    });

  if (
    credentialResult.status ===
    "deferred"
  ) {
    return {
      status:
        "deferred",

      created: false,

      reason:
        credentialResult.reason,
    };
  }

  const authorityPair =
    await crypto.subtle.generateKey(
      {
        name: "ECDSA",
        namedCurve: "P-256",
      },

      true,

      [
        "sign",
        "verify",
      ]
    ) as CryptoKeyPair;

  const [
    authorityPublicJwk,
    authorityPrivateJwk,
  ] = await Promise.all([
    crypto.subtle.exportKey(
      "jwk",
      authorityPair.publicKey
    ),

    crypto.subtle.exportKey(
      "jwk",
      authorityPair.privateKey
    ),
  ]);

  const authorityFingerprint =
    await fingerprintPublicKey(
      authorityPublicJwk
    );

  const certificate =
    authorityCertificatePayload({
      userId:
        cleanUserId,

      identityKeyVersion:
        localBundle.identity
          .keyVersion,

      authorityPublicJwk,

      authorityFingerprint,
    });

  const authoritySignature =
    await signRecoveryAuthority({
      identityPrivateKey:
        localState
          .identityPrivateKey,

      certificate,
    });

  const rawAccountKey =
    randomBytes(32);

  const accountRecoveryKey =
    await importAccountRecoveryKey(
      rawAccountKey
    );

  const encryptedAuthority =
    await encryptAuthorityPrivateJwk({
      userId:
        cleanUserId,

      authorityFingerprint,

      privateJwk:
        authorityPrivateJwk,

      accountRecoveryKey,
    });

  const credentialWrappingKey =
    await deriveCredentialWrappingKey({
      userId:
        cleanUserId,

      credentialId:
        credentialResult
          .credentialId,

      prfOutput:
        credentialResult
          .prfResult,
    });

  const wrappedAccountKey =
    await wrapAccountRecoveryKey({
      userId:
        cleanUserId,

      credentialId:
        credentialResult
          .credentialId,

      rawAccountKey,

      credentialWrappingKey,
    });

  /**
   * Re-import the recovery authority private key as NON-EXTRACTABLE before
   * storing it locally.
   */
  const localAuthorityPrivateKey =
    await crypto.subtle.importKey(
      "jwk",

      authorityPrivateJwk,

      {
        name: "ECDSA",
        namedCurve: "P-256",
      },

      false,

      [
        "sign",
      ]
    );

  const {
    error:
      provisionError,
  } =
    await getSupabase().rpc(
      "provision_my_e2ee_recovery",
      {
        target_recovery_public_jwk:
          authorityPublicJwk,

        target_recovery_fingerprint:
          authorityFingerprint,

        target_recovery_signature:
          authoritySignature,

        target_recovery_key_version:
          RECOVERY_AUTHORITY_KEY_VERSION,

        target_encrypted_authority_private_jwk:
          encryptedAuthority
            .ciphertext,

        target_authority_nonce:
          encryptedAuthority
            .nonce,

        target_credential_id:
          credentialResult
            .credentialId,

        target_prf_salt:
          bytesToBase64Url(
            credentialResult
              .prfSalt
          ),

        target_wrapped_account_key:
          wrappedAccountKey
            .ciphertext,

        target_wrap_nonce:
          wrappedAccountKey
            .nonce,

        target_friendly_name:
          browserFriendlyName(),
      }
    );

  if (
    provisionError
  ) {
    rawAccountKey.fill(0);

    credentialResult
      .prfResult.fill(0);

    throw new Error(
      `WITHRA could not finish encrypted recovery setup. ${provisionError.message}`
    );
  }

  await saveLocalRecoveryState({
    userId:
      cleanUserId,

    credentialId:
      credentialResult
        .credentialId,

    authorityFingerprint,

    accountRecoveryKey,

    authorityPrivateKey:
      localAuthorityPrivateKey,
  });

  rawAccountKey.fill(0);

  credentialResult
    .prfResult.fill(0);

  return {
    status: "ready",

    created: true,

    credentialId:
      credentialResult
        .credentialId,

    authorityFingerprint,
  };
}

/* ==========================================================================
   Device label
   ========================================================================== */

function browserFriendlyName(): string {
  if (
    typeof navigator ===
      "undefined"
  ) {
    return "WITHRA browser";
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

  return "WITHRA browser";
}

/* ==========================================================================
   Future recovery helpers
   ========================================================================== */

/**
 * These exports deliberately exist now because the next step uses the same
 * canonical certificate format to verify the recovery authority on a genuinely
 * new device.
 */

export function createRecoveryAuthorityCertificateForVerification({
  userId,
  identityKeyVersion,
  authorityPublicJwk,
  authorityFingerprint,
}: {
  userId: string;

  identityKeyVersion:
    number;

  authorityPublicJwk:
    JsonWebKey;

  authorityFingerprint:
    string;
}): ArrayBuffer {
  return encodeAuthorityCertificate(
    authorityCertificatePayload({
      userId,
      identityKeyVersion,
      authorityPublicJwk,
      authorityFingerprint,
    })
  );
}

export async function verifyRecoveryAuthoritySignature({
  userId,
  identityKeyVersion,
  identityPublicJwk,
  authorityPublicJwk,
  authorityFingerprint,
  signature,
}: {
  userId: string;

  identityKeyVersion:
    number;

  identityPublicJwk:
    JsonWebKey;

  authorityPublicJwk:
    JsonWebKey;

  authorityFingerprint:
    string;

  signature: string;
}): Promise<boolean> {
  const calculatedFingerprint =
    await fingerprintPublicKey(
      authorityPublicJwk
    );

  if (
    calculatedFingerprint !==
    authorityFingerprint
  ) {
    return false;
  }

  const identityPublicKey =
    await crypto.subtle.importKey(
      "jwk",

      identityPublicJwk,

      {
        name: "ECDSA",
        namedCurve: "P-256",
      },

      false,

      [
        "verify",
      ]
    );

  return crypto.subtle.verify(
    {
      name: "ECDSA",
      hash: "SHA-256",
    },

    identityPublicKey,

    toArrayBuffer(
      base64UrlToBytes(
        signature
      )
    ),

    createRecoveryAuthorityCertificateForVerification({
      userId,
      identityKeyVersion,
      authorityPublicJwk,
      authorityFingerprint,
    })
  );
}