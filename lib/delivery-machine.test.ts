import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DELIVERY_LEASE_MS,
  DELIVERY_RETRY_WINDOW_MS,
  RATE_KEY_WINDOW_MS,
  claimDelivery,
  nextRateKeyExpiry,
  transitionDelivery,
} from "./delivery-machine";

const t0 = 1_700_000_000_000;
const hashA = "a".repeat(64);
const hashB = "b".repeat(64);

test("delivery lease machine tracks ownerPending -> ownerAccepted -> submitted with token guards", () => {
  const initial = claimDelivery(null, {
    payloadHash: hashA,
    token: "tok-1",
    now: t0,
  });
  assert.deepEqual(initial.outcome, { tag: "acquired", ownerAccepted: false });
  assert.equal(initial.action, "insert");

  // Concurrent claim with same payload is pending; different payload conflicts.
  assert.deepEqual(
    claimDelivery(initial.next, {
      payloadHash: hashA,
      token: "tok-2",
      now: t0 + 1000,
    }).outcome,
    { tag: "pending" },
  );
  assert.deepEqual(
    claimDelivery(initial.next, {
      payloadHash: hashB,
      token: "tok-2",
      now: t0 + 1000,
    }).outcome,
    { tag: "conflict" },
  );

  // Wrong token cannot accept owner or mark uncertain.
  assert.equal(
    transitionDelivery(initial.next, {
      type: "ACCEPT_OWNER",
      token: "wrong",
      providerId: "p-1",
      now: t0 + 2000,
    }).accepted,
    false,
  );

  const accepted = transitionDelivery(initial.next, {
    type: "ACCEPT_OWNER",
    token: "tok-1",
    providerId: "p-1",
    now: t0 + 2000,
  });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.next?.phase, "ownerAccepted");

  // Cannot mark uncertain after owner acceptance.
  assert.equal(
    transitionDelivery(accepted.next, { type: "UNCERTAIN", token: "tok-1" })
      .accepted,
    false,
  );

  const completed = transitionDelivery(accepted.next, {
    type: "COMPLETE",
    token: "tok-1",
    confirmationSent: true,
  });
  assert.equal(completed.accepted, true);
  assert.deepEqual(
    claimDelivery(completed.next, {
      payloadHash: hashA,
      token: "tok-3",
      now: t0 + DELIVERY_LEASE_MS + 10_000,
    }).outcome,
    { tag: "complete", confirmationSent: true },
  );
});

test("expired retry window promotes ownerAccepted to submitted and expires unconfirmed claims", () => {
  const first = claimDelivery(null, {
    payloadHash: hashA,
    token: "tok-1",
    now: t0,
  });
  const uncertain = transitionDelivery(first.next, {
    type: "UNCERTAIN",
    token: "tok-1",
  });
  assert.equal(
    claimDelivery(uncertain.next, {
      payloadHash: hashA,
      token: "tok-2",
      now: t0 + DELIVERY_RETRY_WINDOW_MS,
    }).outcome.tag,
    "expired",
  );

  const accepted = transitionDelivery(first.next, {
    type: "ACCEPT_OWNER",
    token: "tok-1",
    providerId: "p-1",
    now: t0 + 1000,
  });
  const promoted = claimDelivery(accepted.next, {
    payloadHash: hashA,
    token: "tok-2",
    now: t0 + DELIVERY_RETRY_WINDOW_MS,
  });
  assert.deepEqual(promoted.outcome, {
    tag: "complete",
    confirmationSent: false,
  });
  assert.equal(promoted.next.phase, "submitted");
  assert.equal(nextRateKeyExpiry(t0), t0 + RATE_KEY_WINDOW_MS);
});
