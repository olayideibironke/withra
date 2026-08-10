/**
 * WITHRA E2EE v1
 *
 * Identity/device registration plus quiet recovered-device bootstrap.
 *
 * NORMAL EXPERIENCE
 * -----------------
 *
 * First browser:
 *
 *   create local identity/device
 *        ↓
 *   register public material
 *        ↓
 *   prepare encrypted recovery
 *
 * Known browser:
 *
 *   reuse local identity/device
 *        ↓
 *   touch device
 *
 * New legitimate browser:
 *
 *   recover through WebAuthn/passkey
 *        ↓
 *   create new local ECDH device key
 *        ↓
 *   recovery authority signs device
 *        ↓
 *   register device
 *        ↓
 *   continue normally
 *
 * Users should never need to understand fingerprints, key envelopes,
 * authorities, key epochs, or "browser linking."
 */

import {
  ensureLocalE2EEIdentity,
  getLocalE2EEPublicBundle,
  type LocalE2EEPublicBundle,
} from "@/lib/e2ee";

import {
  recoverE2EEDevice,
} from "@/lib/e2ee-device-recovery";

import {
  provisionE2EERecovery,
} from "@/lib/e2ee-recovery";

import {
  getSupabase,
} from "@/lib/supabase";

/* ==========================================================================
   Types
   ========================================================================== */

type RemoteIdentity = {
  user_id: string;

  key_version: number;

  identity_public_jwk:
    JsonWebKey;

  identity_fingerprint:
    string;

  algorithm: string;

  created_at: string;
};

type RemoteDevice = {
  id: string;

  identity_key_version:
    number;

  agreement_public_jwk:
    JsonWebKey;

  device_key_fingerprint:
    string;

  device_signature:
    string;

  agreement_algorithm:
    string;

  device_label:
    string | null;

  created_at: string;

  last_seen_at:
    string | null;

  revoked_at:
    string | null;
};

type RemoteE2EEState = {
  identity:
    RemoteIdentity | null;

  devices:
    RemoteDevice[];
};

export type E2EERegistrationResult = {
  status: "ready";

  identityCreated:
    boolean;

  deviceCreated:
    boolean;

  recoveredDevice:
    boolean;

  recovery:
    "ready" | "deferred";

  bundle:
    LocalE2EEPublicBundle;
};

/* ==========================================================================
   Parsing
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
      "string" ||
    typeof value.created_at !==
      "string"
  ) {
    return null;
  }

  return {
    user_id:
      value.user_id,

    key_version:
      value.key_version,

    identity_public_jwk:
      value.identity_public_jwk as JsonWebKey,

    identity_fingerprint:
      value.identity_fingerprint,

    algorithm:
      value.algorithm,

    created_at:
      value.created_at,
  };
}

function readRemoteDevice(
  value: unknown
): RemoteDevice | null {
  if (!isObject(value)) {
    return null;
  }

  if (
    typeof value.id !==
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
      "string" ||
    typeof value.created_at !==
      "string"
  ) {
    return null;
  }

  return {
    id:
      value.id,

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
      typeof value.device_label ===
      "string"
        ? value.device_label
        : null,

    created_at:
      value.created_at,

    last_seen_at:
      typeof value.last_seen_at ===
      "string"
        ? value.last_seen_at
        : null,

    revoked_at:
      typeof value.revoked_at ===
      "string"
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

  const devices =
    Array.isArray(
      value.devices
    )
      ? value.devices
          .map(
            readRemoteDevice
          )
          .filter(
            (
              device
            ): device is RemoteDevice =>
              device !== null
          )
      : [];

  return {
    identity:
      readRemoteIdentity(
        value.identity
      ),

    devices,
  };
}

function fingerprintsMatch(
  first: string,
  second: string
): boolean {
  return (
    first.trim() ===
    second.trim()
  );
}

/* ==========================================================================
   Remote state
   ========================================================================== */

async function getRemoteE2EEState(): Promise<RemoteE2EEState> {
  const {
    data,
    error,
  } =
    await getSupabase().rpc(
      "get_my_e2ee_state"
    );

  if (error) {
    throw new Error(
      `WITHRA could not read your encryption state. ${error.message}`
    );
  }

  return parseRemoteState(
    data
  );
}

/* ==========================================================================
   Identity registration
   ========================================================================== */

async function registerIdentity(
  bundle:
    LocalE2EEPublicBundle
): Promise<void> {
  const {
    error,
  } =
    await getSupabase().rpc(
      "register_my_e2ee_identity",
      {
        target_public_jwk:
          bundle.identity
            .publicJwk,

        target_fingerprint:
          bundle.identity
            .fingerprint,

        target_algorithm:
          bundle.identity
            .algorithm,
      }
    );

  if (error) {
    throw new Error(
      `WITHRA could not register your encryption identity. ${error.message}`
    );
  }
}

/* ==========================================================================
   Identity-signed device registration
   ========================================================================== */

async function registerDevice(
  bundle:
    LocalE2EEPublicBundle
): Promise<void> {
  const {
    error,
  } =
    await getSupabase().rpc(
      "register_my_e2ee_device",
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

        target_identity_key_version:
          bundle.device
            .identityKeyVersion,

        target_agreement_algorithm:
          bundle.device
            .agreementAlgorithm,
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
  } =
    await getSupabase().rpc(
      "touch_my_e2ee_device",
      {
        target_device_id:
          deviceId,
      }
    );

  if (error) {
    throw new Error(
      `WITHRA could not refresh this encryption device. ${error.message}`
    );
  }
}

/* ==========================================================================
   Quiet recovery provisioning
   ========================================================================== */

async function prepareRecoveryQuietly(
  userId: string
): Promise<
  "ready" | "deferred"
> {
  try {
    const result =
      await provisionE2EERecovery({
        userId,

        mode: "quiet",
      });

    return result.status ===
      "ready"
      ? "ready"
      : "deferred";
  } catch (caught) {
    /**
     * Recovery provisioning should never break an otherwise valid local
     * messaging device.
     *
     * Development receives diagnostics. Production does not expose recovery
     * internals to ordinary users.
     */
    if (
      process.env.NODE_ENV ===
      "development"
    ) {
      console.warn(
        "WITHRA recovery provisioning was deferred:",
        caught
      );
    }

    return "deferred";
  }
}

/* ==========================================================================
   Ready result
   ========================================================================== */

async function readyResult({
  userId,
  bundle,
  identityCreated,
  deviceCreated,
  recoveredDevice,
}: {
  userId: string;

  bundle:
    LocalE2EEPublicBundle;

  identityCreated:
    boolean;

  deviceCreated:
    boolean;

  recoveredDevice:
    boolean;
}): Promise<E2EERegistrationResult> {
  const recovery =
    await prepareRecoveryQuietly(
      userId
    );

  return {
    status: "ready",

    identityCreated,

    deviceCreated,

    recoveredDevice,

    recovery,

    bundle,
  };
}

/* ==========================================================================
   Main initialization
   ========================================================================== */

export async function ensureE2EERegistration(
  userId: string
): Promise<E2EERegistrationResult> {
  const cleanUserId =
    userId.trim();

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

  /* ==========================================================================
     1. First-ever account encryption registration
     ========================================================================== */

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

    /**
     * Re-read to guard against competing initialization tabs.
     */
    const remoteAfterIdentity =
      await getRemoteE2EEState();

    if (
      !remoteAfterIdentity.identity
    ) {
      throw new Error(
        "WITHRA could not confirm the encryption identity."
      );
    }

    if (
      !fingerprintsMatch(
        remoteAfterIdentity
          .identity
          .identity_fingerprint,

        localBundle.identity
          .fingerprint
      )
    ) {
      throw new Error(
        "WITHRA detected conflicting account encryption state."
      );
    }

    const existingDevice =
      remoteAfterIdentity
        .devices.find(
          (device) =>
            device.id ===
            localBundle!.device.id
        );

    let deviceCreated =
      false;

    if (!existingDevice) {
      await registerDevice(
        localBundle
      );

      deviceCreated =
        true;
    } else if (
      existingDevice.revoked_at
    ) {
      throw new Error(
        "This encryption device is no longer active."
      );
    } else {
      await touchDevice(
        localBundle.device.id
      );
    }

    return readyResult({
      userId:
        cleanUserId,

      bundle:
        localBundle,

      identityCreated:
        true,

      deviceCreated,

      recoveredDevice:
        false,
    });
  }

  /* ==========================================================================
     2. Brand-new browser/device with no local encryption state
     ========================================================================== */

  if (!localBundle) {
    /**
     * This is the major behavior change.
     *
     * OLD:
     *
     *   throw "browser is not linked"
     *
     * NEW:
     *
     *   recover account authority
     *       ↓
     *   create fresh local ECDH device key
     *       ↓
     *   recovery authority signs it
     *       ↓
     *   register it with WITHRA
     *       ↓
     *   persist local device state
     */
    const recovered =
      await recoverE2EEDevice({
        userId:
          cleanUserId,
      });

    if (
      recovered.status ===
      "ready"
    ) {
      localBundle =
        recovered.bundle;

      /**
       * The recovered-device RPC already registered this device. Re-read
       * server state so we confirm the bootstrap before declaring success.
       */
      const remoteAfterRecovery =
        await getRemoteE2EEState();

      if (
        !remoteAfterRecovery.identity
      ) {
        throw new Error(
          "WITHRA could not confirm recovered encryption state."
        );
      }

      if (
        !fingerprintsMatch(
          remoteAfterRecovery
            .identity
            .identity_fingerprint,

          localBundle.identity
            .fingerprint
        )
      ) {
        throw new Error(
          "WITHRA rejected recovered account encryption state."
        );
      }

      const recoveredDevice =
        remoteAfterRecovery
          .devices.find(
            (device) =>
              device.id ===
              localBundle!.device.id
          );

      if (
        !recoveredDevice ||
        recoveredDevice
          .revoked_at
      ) {
        throw new Error(
          "WITHRA could not confirm this recovered device."
        );
      }

      return readyResult({
        userId:
          cleanUserId,

        bundle:
          localBundle,

        identityCreated:
          false,

        deviceCreated:
          true,

        recoveredDevice:
          true,
      });
    }

    /**
     * No cryptographic replacement identity is created here.
     *
     * If the user's authenticator is not presently available, the application
     * remains fail-closed. Messenger UI will stop exposing this implementation
     * detail in the following UI cleanup step.
     */
    throw new Error(
      "WITHRA could not restore secure messaging on this device yet."
    );
  }

  /* ==========================================================================
     3. Existing browser identity must match account identity
     ========================================================================== */

  if (
    !fingerprintsMatch(
      remoteBefore.identity
        .identity_fingerprint,

      localBundle.identity
        .fingerprint
    )
  ) {
    throw new Error(
      "WITHRA detected conflicting encryption state on this browser."
    );
  }

  const existingDevice =
    remoteBefore.devices.find(
      (device) =>
        device.id ===
        localBundle!.device.id
    );

  /* ==========================================================================
     4. Existing registered device
     ========================================================================== */

  if (existingDevice) {
    if (
      existingDevice.revoked_at
    ) {
      throw new Error(
        "This encryption device is no longer active."
      );
    }

    if (
      !fingerprintsMatch(
        existingDevice
          .device_key_fingerprint,

        localBundle.device
          .fingerprint
      )
    ) {
      throw new Error(
        "WITHRA detected conflicting encryption-device state."
      );
    }

    await touchDevice(
      localBundle.device.id
    );

    return readyResult({
      userId:
        cleanUserId,

      bundle:
        localBundle,

      identityCreated:
        false,

      deviceCreated:
        false,

      recoveredDevice:
        false,
    });
  }

  /* ==========================================================================
     5. Browser owns original identity but device row is missing
     ========================================================================== */

  await registerDevice(
    localBundle
  );

  return readyResult({
    userId:
      cleanUserId,

    bundle:
      localBundle,

    identityCreated:
      false,

    deviceCreated:
      true,

    recoveredDevice:
      false,
  });
}

/* ==========================================================================
   Browser label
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