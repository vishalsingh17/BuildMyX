import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_NOTIFICATION_ATTEMPTS,
  NOTIFICATION_RETRY_DELAY_MS,
  canCancelNotification,
  canEnqueueNotification,
  initialNotificationState,
  nextReconcileAction,
  notificationFromRecord,
  notificationPatch,
  notificationReducer as reduce,
} from "./notification-machine";

const t0 = 1_700_000_000_000;
const expiresAt = t0 + 30 * 24 * 60 * 60_000;

test("notification state enforces linear queuing, 5-attempt cap, and no webhook downgrade", () => {
  let state = initialNotificationState(t0);
  assert.equal(canEnqueueNotification(state, expiresAt, t0), true);
  assert.equal(canCancelNotification(state), false);

  state = reduce(state, { type: "CONFIG_MISSING", now: t0 });
  assert.equal(state.status, "unconfigured");
  assert.equal(state.attempts, 0);
  assert.equal(state.checkAt, t0 + NOTIFICATION_RETRY_DELAY_MS);

  for (let i = 1; i <= MAX_NOTIFICATION_ATTEMPTS; i++) {
    state = reduce(state, { type: "ENQUEUE_FAILED", now: t0 + i * 1000 });
    assert.equal(state.status, "queueError");
    assert.equal(state.attempts, i);
  }
  assert.equal(canEnqueueNotification(state, expiresAt, t0), false);
  assert.equal(
    nextReconcileAction(state, expiresAt, state.checkAt),
    "failExhausted",
  );
  state = reduce(state, { type: "EXHAUSTED" });
  assert.equal(state.status, "failed");

  // Re-enqueuing or webhook delivery cannot resurrect a failed record.
  assert.equal(
    reduce(state, { type: "ENQUEUED", emailId: "e-1", now: t0 }),
    state,
  );
  assert.equal(
    reduce(state, { type: "WEBHOOK_EVENT", eventType: "email.delivered" }),
    state,
  );
});

test("queued notifications advance cleanly and ignore out-of-order sent webhooks after delivery", () => {
  let state = reduce(initialNotificationState(t0), {
    type: "ENQUEUED",
    emailId: "email-123",
    now: t0,
  });
  assert.equal(state.status, "queued");
  assert.equal(canCancelNotification(state), true);
  assert.equal(nextReconcileAction(state, expiresAt, state.checkAt), "poll");

  state = reduce(state, { type: "WEBHOOK_EVENT", eventType: "email.delivered" });
  assert.equal(state.status, "delivered");
  assert.equal(canCancelNotification(state), false);
  assert.equal(
    reduce(state, { type: "WEBHOOK_EVENT", eventType: "email.sent" }),
    state,
  );

  // Late bounce/complaint transitions delivered -> failed.
  state = reduce(state, { type: "WEBHOOK_EVENT", eventType: "email.bounced" });
  assert.equal(state.status, "failed");
  assert.equal(notificationPatch(state).notificationEmailId, "email-123");
});

test("notificationFromRecord restores persisted states and flags corrupted missing emailId", () => {
  const queued = notificationFromRecord({
    notificationStatus: "queued",
    notificationEmailId: "email-1",
    notificationAttempts: 1,
    notificationCheckAt: t0,
  });
  assert.deepEqual(queued, {
    status: "queued",
    emailId: "email-1",
    attempts: 1,
    checkAt: t0,
  });

  const corrupt = notificationFromRecord({
    notificationStatus: "queued",
    notificationAttempts: 1,
    notificationCheckAt: t0,
  });
  assert.equal(corrupt.status, "failed");
});
