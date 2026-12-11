import type { DeliveryClaim } from "./delivery-protocol";

export const DELIVERY_LEASE_MS = 60_000;
export const DELIVERY_RETRY_WINDOW_MS = 23 * 60 * 60_000;
export const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60_000;
export const RATE_KEY_WINDOW_MS = 10 * 60_000;

export type DeliveryPhase =
  | "ownerPending"
  | "ownerUnconfirmed"
  | "ownerAccepted"
  | "submitted";

export type DeliveryRecordState =
  | {
      phase: "ownerPending";
      payloadHash: string;
      leaseToken: string;
      leaseUntil: number;
      createdAt: number;
      expiresAt: number;
    }
  | {
      phase: "ownerUnconfirmed";
      payloadHash: string;
      leaseToken: "";
      leaseUntil: 0;
      createdAt: number;
      expiresAt: number;
    }
  | {
      phase: "ownerAccepted";
      payloadHash: string;
      leaseToken: string;
      leaseUntil: number;
      ownerProviderId: string;
      createdAt: number;
      expiresAt: number;
    }
  | {
      phase: "submitted";
      payloadHash: string;
      leaseToken: "";
      leaseUntil: 0;
      ownerProviderId?: string;
      confirmationSent: boolean;
      createdAt: number;
      expiresAt: number;
    };

export type StoredDeliveryRecord = {
  payloadHash: string;
  phase: DeliveryPhase;
  leaseToken: string;
  leaseUntil: number;
  ownerProviderId?: string;
  confirmationSent?: boolean;
  _creationTime: number;
  expiresAt: number;
};

export function deliveryFromRecord(
  record: StoredDeliveryRecord,
): DeliveryRecordState {
  switch (record.phase) {
    case "ownerPending":
      return {
        phase: "ownerPending",
        payloadHash: record.payloadHash,
        leaseToken: record.leaseToken,
        leaseUntil: record.leaseUntil,
        createdAt: record._creationTime,
        expiresAt: record.expiresAt,
      };
    case "ownerUnconfirmed":
      return {
        phase: "ownerUnconfirmed",
        payloadHash: record.payloadHash,
        leaseToken: "",
        leaseUntil: 0,
        createdAt: record._creationTime,
        expiresAt: record.expiresAt,
      };
    case "ownerAccepted":
      return {
        phase: "ownerAccepted",
        payloadHash: record.payloadHash,
        leaseToken: record.leaseToken,
        leaseUntil: record.leaseUntil,
        ownerProviderId: record.ownerProviderId ?? "",
        createdAt: record._creationTime,
        expiresAt: record.expiresAt,
      };
    case "submitted":
      return {
        phase: "submitted",
        payloadHash: record.payloadHash,
        leaseToken: "",
        leaseUntil: 0,
        ...(record.ownerProviderId
          ? { ownerProviderId: record.ownerProviderId }
          : {}),
        confirmationSent: record.confirmationSent === true,
        createdAt: record._creationTime,
        expiresAt: record.expiresAt,
      };
  }
}

export function deliveryPatch(state: DeliveryRecordState) {
  return {
    phase: state.phase,
    leaseToken: state.leaseToken,
    leaseUntil: state.leaseUntil,
    ...(state.phase === "ownerAccepted"
      ? { ownerProviderId: state.ownerProviderId }
      : state.phase === "submitted"
        ? { confirmationSent: state.confirmationSent }
        : {}),
  };
}

export function claimDelivery(
  current: DeliveryRecordState | null,
  input: { payloadHash: string; token: string; now: number },
): {
  next: DeliveryRecordState;
  outcome: DeliveryClaim;
  action: "insert" | "patch" | "noop";
} {
  if (!current) {
    return {
      next: {
        phase: "ownerPending",
        payloadHash: input.payloadHash,
        leaseToken: input.token,
        leaseUntil: input.now + DELIVERY_LEASE_MS,
        createdAt: input.now,
        expiresAt: input.now + DELIVERY_RETENTION_MS,
      },
      outcome: { tag: "acquired", ownerAccepted: false },
      action: "insert",
    };
  }
  if (current.payloadHash !== input.payloadHash)
    return { next: current, outcome: { tag: "conflict" }, action: "noop" };
  if (current.phase === "submitted")
    return {
      next: current,
      outcome: {
        tag: "complete",
        confirmationSent: current.confirmationSent,
      },
      action: "noop",
    };
  if (current.leaseUntil > input.now)
    return { next: current, outcome: { tag: "pending" }, action: "noop" };
  if (input.now - current.createdAt >= DELIVERY_RETRY_WINDOW_MS) {
    // Never resend an uncertain owner message after provider deduplication may expire.
    if (current.phase !== "ownerAccepted")
      return { next: current, outcome: { tag: "expired" }, action: "noop" };
    return {
      next: {
        phase: "submitted",
        payloadHash: current.payloadHash,
        leaseToken: "",
        leaseUntil: 0,
        ...(current.ownerProviderId
          ? { ownerProviderId: current.ownerProviderId }
          : {}),
        confirmationSent: false,
        createdAt: current.createdAt,
        expiresAt: current.expiresAt,
      },
      outcome: { tag: "complete", confirmationSent: false },
      action: "patch",
    };
  }
  if (current.phase === "ownerAccepted")
    return {
      next: {
        ...current,
        leaseToken: input.token,
        leaseUntil: input.now + DELIVERY_LEASE_MS,
      },
      outcome: { tag: "acquired", ownerAccepted: true },
      action: "patch",
    };
  return {
    next: {
      phase: "ownerPending",
      payloadHash: current.payloadHash,
      leaseToken: input.token,
      leaseUntil: input.now + DELIVERY_LEASE_MS,
      createdAt: current.createdAt,
      expiresAt: current.expiresAt,
    },
    outcome: { tag: "acquired", ownerAccepted: false },
    action: "patch",
  };
}

export type DeliveryLeaseEvent =
  | { type: "ACCEPT_OWNER"; token: string; providerId: string; now: number }
  | { type: "COMPLETE"; token: string; confirmationSent: boolean }
  | { type: "UNCERTAIN"; token: string };

export function transitionDelivery(
  current: DeliveryRecordState | null,
  event: DeliveryLeaseEvent,
): { next: DeliveryRecordState | null; accepted: boolean } {
  if (!current) return { next: null, accepted: false };
  switch (event.type) {
    case "ACCEPT_OWNER":
      if (
        current.phase !== "ownerPending" ||
        current.leaseToken !== event.token
      )
        return { next: current, accepted: false };
      return {
        next: {
          phase: "ownerAccepted",
          payloadHash: current.payloadHash,
          leaseToken: current.leaseToken,
          leaseUntil: event.now + DELIVERY_LEASE_MS,
          ownerProviderId: event.providerId,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        },
        accepted: true,
      };
    case "COMPLETE":
      if (
        current.phase !== "ownerAccepted" ||
        current.leaseToken !== event.token
      )
        return { next: current, accepted: false };
      return {
        next: {
          phase: "submitted",
          payloadHash: current.payloadHash,
          leaseToken: "",
          leaseUntil: 0,
          ownerProviderId: current.ownerProviderId,
          confirmationSent: event.confirmationSent,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        },
        accepted: true,
      };
    case "UNCERTAIN":
      if (
        current.phase !== "ownerPending" ||
        current.leaseToken !== event.token
      )
        return { next: current, accepted: false };
      return {
        next: {
          phase: "ownerUnconfirmed",
          payloadHash: current.payloadHash,
          leaseToken: "",
          leaseUntil: 0,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        },
        accepted: true,
      };
  }
}

export function nextRateKeyExpiry(now: number): number {
  return now + RATE_KEY_WINDOW_MS;
}
