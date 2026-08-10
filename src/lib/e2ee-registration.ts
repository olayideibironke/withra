/**
 * WITHRA E2EE v1
 *
 * Public identity/device registration.
 *
 * This module connects the local browser encryption vault to Supabase.
 *
 * SUPABASE MAY RECEIVE:
 * - identity public key
 * - identity fingerprint
 * - device public key
 * - device fingerprint
 * - device certificate signature
 * - non-secret device metadata
 *
 * SUPABASE MUST NEVER RECEIVE:
 * - identity private key
 * - agreement private key
 * - plaintext conversation keys
 */

import {
  ensureLocalE2EEIdentity,
  getLocalE2EEPublicBundle,
  type LocalE2EEPublicBundle,
} from "@/lib/e2ee";
import { getSupabase } from "@/lib/supabase";

/* ==========================================================================
   Types
   ========================================================================== */

type RemoteIdentity = {
  user_id: string;
  key_version: number;
  identity_public_jwk: JsonWebKey;
  identity_fingerprint: string;
  algorithm: string;
  created_at: string;
};

type RemoteDevice = {
  id: string;
  identity_key_version: number;
  agreement_public_jwk: JsonWebKey;
  device_key_fingerprint: string;
  device_signature: string;
  agreement_algorithm: string;
  device_label: string | null;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
};

type RemoteE2EEState = {
  identity: RemoteIdentity | null;
  devices: RemoteDevice[];
};

export type E2EERegistrationResult = {
  status: "ready";

  identityCreated: boolean;
  deviceCreated: boolean;

  bundle: LocalE2EEPublicBundle;
};

/* ==========================================================================
   Helpers
   ========================================================================== */

function isObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function readRemoteIdentity(
  value: unknown
): RemoteIdentity | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.user_id !== "string" ||
    typeof value.key_version !== "number" ||
    !isObject(value.identity_public_jwk) ||
    typeof value.identity_fingerprint !== "string" ||
    typeof value.algorithm !== "string" ||
    typeof value.created_at !== "string"
  ) {
    return null;
  }

  return {
    user_id: value.user_id,
    key_version: value.key_version,
    identity_public_jwk:
      value.identity_public_jwk as JsonWebKey,
    identity_fingerprint:
      value.identity_fingerprint,
    algorithm: value.algorithm,
    created_at: value.created_at,
  };
}

function readRemoteDevice(
  value: unknown
): RemoteDevice | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.id !== "string" ||
    typeof value.identity_key_version !== "number" ||
    !isObject(value.agreement_public_jwk) ||
    typeof value.device_key_fingerprint !== "string" ||
    typeof value.device_signature !== "string" ||
    typeof value.agreement_algorithm !== "string" ||
    typeof value.created_at !== "string"
  ) {
    return null;
  }

  return {
    id: value.id,

    identity_key_version:
      value.identity_key_version,

    agreement_public_jwk:
      value.agreement_public_jwk as JsonWebKey,

    device_key_fingerprint:
      value.device_key_fingerprint,

    device_signature:
      value.device_signature,

    agreement_algorithm:
      value.agreement_algorithm,

    device_label:
      typeof value.device_label === "string"
        ? value.device_label
        : null,

    created_at:
      value.created_at,

    last_seen_at:
      typeof value.last_seen_at === "string"
        ? value.last_seen_at
        : null,

    revoked_at:
      typeof value.revoked_at === "string"
        ? value.revoked_at
        : null,
  };
}

function parseRemoteState(
  value: unknown
): RemoteE2EEState {
  if (!isObject(value)) {
    return {
      identity: null,
      devices: [],
    };
  }

  const devices = Array.isArray(value.devices)
    ? value.devices
        .map(readRemoteDevice)
        .filter(
          (
            device
          ): device is RemoteDevice =>
            device !== null
        )
    : [];

  return {
    identity:
      readRemoteIdentity(value.identity),

    devices,
  };
}

function fingerprintsMatch(
  first: string,
  second: string
): boolean {
  return first.trim() === second.trim();
}

/* ==========================================================================
   Remote state
   ========================================================================== */

async function getRemoteE2EEState(): Promise<RemoteE2EEState> {
  const {
    data,
    error,
  } = await getSupabase().rpc(
    "get_my_e2ee_state"
  );

  if (error) {
    throw new Error(
      `WITHRA could not read your encryption state. ${error.message}`
    );
  }

  return parseRemoteState(data);
}

/* ==========================================================================
   Identity registration
   ========================================================================== */

async function registerIdentity(
  bundle: LocalE2EEPublicBundle
): Promise<void> {
  const {
    error,
  } = await getSupabase().rpc(
    "register_my_e2ee_identity",
    {
      target_public_jwk:
        bundle.identity.publicJwk,

      target_fingerprint:
        bundle.identity.fingerprint,

      target_algorithm:
        bundle.identity.algorithm,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not register your encryption identity. ${error.message}`
    );
  }
}

/* ==========================================================================
   Device registration
   ========================================================================== */

async function registerDevice(
  bundle: LocalE2EEPublicBundle
): Promise<void> {
  const {
    error,
  } = await getSupabase().rpc(
    "register_my_e2ee_device",
    {
      target_device_id:
        bundle.device.id,

      target_agreement_public_jwk:
        bundle.device.agreementPublicJwk,

      target_device_fingerprint:
        bundle.device.fingerprint,

      target_device_signature:
        bundle.device.signature,

      target_device_label:
        bundle.device.label,

      target_identity_key_version:
        bundle.device.identityKeyVersion,

      target_agreement_algorithm:
        bundle.device.agreementAlgorithm,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not register this encryption device. ${error.message}`
    );
  }
}

async function touchDevice(
  deviceId: string
): Promise<void> {
  const {
    error,
  } = await getSupabase().rpc(
    "touch_my_e2ee_device",
    {
      target_device_id: deviceId,
    }
  );

  if (error) {
    throw new Error(
      `WITHRA could not refresh this encryption device. ${error.message}`
    );
  }
}

/* ==========================================================================
   Main initialization
   ========================================================================== */

/**
 * Make the current browser ready for WITHRA E2EE.
 *
 * FIRST DEVICE
 * ------------
 *
 * No remote identity exists:
 *
 *   generate local non-extractable private keys
 *       ↓
 *   store private keys in IndexedDB
 *       ↓
 *   publish only public identity/device material
 *
 *
 * KNOWN DEVICE
 * ------------
 *
 * Remote identity exists and the local identity fingerprint matches:
 *
 *   reuse local keys
 *       ↓
 *   register/touch current device
 *
 *
 * UNLINKED NEW DEVICE
 * -------------------
 *
 * Remote identity exists but this browser has no matching identity private key:
 *
 *   STOP
 *
 * We deliberately do not generate a replacement identity.
 *
 * A later WITHRA device-link/recovery flow will authorize new devices without
 * silently changing the user's cryptographic identity.
 */
export async function ensureE2EERegistration(
  userId: string
): Promise<E2EERegistrationResult> {
  const cleanUserId = userId.trim();

  if (!cleanUserId) {
    throw new Error(
      "A WITHRA user id is required to initialize encryption."
    );
  }

  const remoteBefore =
    await getRemoteE2EEState();

  let localBundle =
    await getLocalE2EEPublicBundle(
      cleanUserId
    );

  let identityCreated = false;
  let deviceCreated = false;

  /* ------------------------------------------------------------------------
     First-ever encryption registration for this account
     ------------------------------------------------------------------------ */

  if (!remoteBefore.identity) {
    if (!localBundle) {
      localBundle =
        await ensureLocalE2EEIdentity(
          cleanUserId,
          browserDeviceLabel()
        );
    }

    await registerIdentity(
      localBundle
    );

    identityCreated = true;

    /**
     * Re-read the server after registration.
     *
     * This protects against two tabs racing to initialize the same account.
     */
    const remoteAfterIdentity =
      await getRemoteE2EEState();

    if (!remoteAfterIdentity.identity) {
      throw new Error(
        "WITHRA created a local encryption identity but could not confirm its public registration."
      );
    }

    if (
      !fingerprintsMatch(
        remoteAfterIdentity.identity
          .identity_fingerprint,
        localBundle.identity.fingerprint
      )
    ) {
      throw new Error(
        "WITHRA detected a conflicting encryption identity. Encryption was stopped to protect this account."
      );
    }

    const existingDevice =
      remoteAfterIdentity.devices.find(
        (device) =>
          device.id ===
          localBundle!.device.id
      );

    if (!existingDevice) {
      await registerDevice(
        localBundle
      );

      deviceCreated = true;
    } else if (
      existingDevice.revoked_at
    ) {
      throw new Error(
        "This local encryption device has been revoked."
      );
    } else {
      await touchDevice(
        localBundle.device.id
      );
    }

    return {
      status: "ready",
      identityCreated,
      deviceCreated,
      bundle: localBundle,
    };
  }

  /* ------------------------------------------------------------------------
     Account already has a cryptographic identity
     ------------------------------------------------------------------------ */

  if (!localBundle) {
    throw new Error(
      "This WITHRA account is encrypted, but this browser is not yet linked to its encryption identity. A secure device-link flow is required before encrypted conversations can be opened here."
    );
  }

  if (
    !fingerprintsMatch(
      remoteBefore.identity
        .identity_fingerprint,
      localBundle.identity.fingerprint
    )
  ) {
    throw new Error(
      "The encryption identity stored on this browser does not match the WITHRA identity registered for this account. WITHRA will not replace either identity automatically."
    );
  }

  const existingDevice =
    remoteBefore.devices.find(
      (device) =>
        device.id ===
        localBundle!.device.id
    );

  if (existingDevice) {
    if (existingDevice.revoked_at) {
      throw new Error(
        "This encryption device has been revoked and cannot be used."
      );
    }

    if (
      !fingerprintsMatch(
        existingDevice
          .device_key_fingerprint,
        localBundle.device.fingerprint
      )
    ) {
      throw new Error(
        "WITHRA detected a device-key fingerprint mismatch. Encryption was stopped to protect this account."
      );
    }

    await touchDevice(
      localBundle.device.id
    );

    return {
      status: "ready",
      identityCreated: false,
      deviceCreated: false,
      bundle: localBundle,
    };
  }

  /**
   * The browser possesses the correct long-lived identity private key but its
   * particular device agreement key has not yet been registered.
   *
   * This can happen after an interrupted first registration.
   */
  await registerDevice(
    localBundle
  );

  deviceCreated = true;

  return {
    status: "ready",
    identityCreated: false,
    deviceCreated,
    bundle: localBundle,
  };
}

/* ==========================================================================
   Browser label
   ========================================================================== */

function browserDeviceLabel(): string {
  if (
    typeof navigator === "undefined"
  ) {
    return "Web browser";
  }

  const userAgent =
    navigator.userAgent;

  if (/Edg\//i.test(userAgent)) {
    return "Microsoft Edge";
  }

  if (
    /Chrome\//i.test(userAgent) &&
    !/Edg\//i.test(userAgent)
  ) {
    return "Google Chrome";
  }

  if (/Firefox\//i.test(userAgent)) {
    return "Mozilla Firefox";
  }

  if (
    /Safari\//i.test(userAgent) &&
    !/Chrome\//i.test(userAgent)
  ) {
    return "Safari";
  }

  return "Web browser";
}