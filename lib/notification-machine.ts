export const NOTIFICATION_RETRY_DELAY_MS = 5 * 60_000;
export const MAX_NOTIFICATION_ATTEMPTS = 5;

export type NotificationStatus =
  | "unconfigured"
  | "queueError"
  | "queued"
  | "sent"
  | "delivered"
  | "failed";

export type NotificationState =
  | {
      status: "unconfigured";
      attempts: number;
      checkAt: number;
    }
  | {
      status: "queueError";
      attempts: number;
      checkAt: number;
      lastError: string;
    }
  | {
      status: "queued" | "sent" | "delivered";
      emailId: string;
      attempts: number;
      checkAt: number;
    }
  | {
      status: "failed";
      emailId?: string;
      attempts: number;
      checkAt: number;
      lastError: string;
    };

export type NotificationEvent =
  | { type: "CONFIG_MISSING"; now: number }
  | { type: "ENQUEUED"; emailId: string; now: number }
  | { type: "ENQUEUE_FAILED"; now: number }
  | { type: "EXHAUSTED" }
  | { type: "WEBHOOK_EVENT"; eventType: string }
  | {
      type: "STATUS_POLLED";
      now: number;
      providerStatus: "queued" | "sent" | "delivered" | "failed";
    };

export type NotificationRecordFields = {
  notificationStatus: NotificationStatus;
  notificationEmailId?: string;
  notificationAttempts: number;
  notificationCheckAt: number;
  notificationLastError?: string;
};

export function initialNotificationState(now: number): NotificationState {
  return { status: "unconfigured", attempts: 0, checkAt: now };
}

export function notificationFromRecord(
  record: NotificationRecordFields,
): NotificationState {
  const attempts = record.notificationAttempts;
  const checkAt = record.notificationCheckAt;
  switch (record.notificationStatus) {
    case "unconfigured":
      return { status: "unconfigured", attempts, checkAt };
    case "queueError":
      return {
        status: "queueError",
        attempts,
        checkAt,
        lastError:
          record.notificationLastError ??
          "Notification could not be queued. Scheduled retry pending.",
      };
    case "queued":
    case "sent":
    case "delivered":
      if (record.notificationEmailId)
        return {
          status: record.notificationStatus,
          emailId: record.notificationEmailId,
          attempts,
          checkAt,
        };
      return {
        status: "failed",
        attempts,
        checkAt,
        lastError: "Owner email record is missing a provider identifier.",
      };
    case "failed":
      return {
        status: "failed",
        emailId: record.notificationEmailId,
        attempts,
        checkAt,
        lastError:
          record.notificationLastError ??
          "Owner email failed, bounced or was marked as spam.",
      };
  }
}

export function notificationPatch(
  state: NotificationState,
): NotificationRecordFields {
  switch (state.status) {
    case "unconfigured":
      return {
        notificationStatus: "unconfigured",
        notificationAttempts: state.attempts,
        notificationCheckAt: state.checkAt,
        notificationLastError: undefined,
      };
    case "queueError":
      return {
        notificationStatus: "queueError",
        notificationAttempts: state.attempts,
        notificationCheckAt: state.checkAt,
        notificationLastError: state.lastError,
      };
    case "queued":
    case "sent":
    case "delivered":
      return {
        notificationStatus: state.status,
        notificationEmailId: state.emailId,
        notificationAttempts: state.attempts,
        notificationCheckAt: state.checkAt,
        notificationLastError: undefined,
      };
    case "failed":
      return {
        notificationStatus: "failed",
        ...(state.emailId ? { notificationEmailId: state.emailId } : {}),
        notificationAttempts: state.attempts,
        notificationCheckAt: state.checkAt,
        notificationLastError: state.lastError,
      };
  }
}

export function canEnqueueNotification(
  state: NotificationState,
  expiresAt: number,
  now: number,
): boolean {
  return (
    (state.status === "unconfigured" || state.status === "queueError") &&
    state.attempts < MAX_NOTIFICATION_ATTEMPTS &&
    expiresAt > now
  );
}

export function canCancelNotification(state: NotificationState): boolean {
  return state.status === "queued";
}

export type ReconcileAction = "skip" | "poll" | "failExhausted" | "enqueue";

export function nextReconcileAction(
  state: NotificationState,
  expiresAt: number,
  now: number,
): ReconcileAction {
  if (expiresAt <= now || state.checkAt > now) return "skip";
  if (state.status === "queued") return "poll";
  if (state.status === "unconfigured" || state.status === "queueError")
    return state.attempts >= MAX_NOTIFICATION_ATTEMPTS
      ? "failExhausted"
      : "enqueue";
  return "skip";
}

export function notificationReducer(
  state: NotificationState,
  event: NotificationEvent,
): NotificationState {
  switch (event.type) {
    case "CONFIG_MISSING":
      if (state.status !== "unconfigured" && state.status !== "queueError")
        return state;
      return {
        status: "unconfigured",
        attempts: state.attempts,
        checkAt: event.now + NOTIFICATION_RETRY_DELAY_MS,
      };
    case "ENQUEUED":
      if (
        (state.status !== "unconfigured" && state.status !== "queueError") ||
        state.attempts >= MAX_NOTIFICATION_ATTEMPTS
      )
        return state;
      return {
        status: "queued",
        emailId: event.emailId,
        attempts: state.attempts + 1,
        checkAt: event.now + NOTIFICATION_RETRY_DELAY_MS,
      };
    case "ENQUEUE_FAILED":
      if (state.status !== "unconfigured" && state.status !== "queueError")
        return state;
      return {
        status: "queueError",
        attempts: state.attempts + 1,
        checkAt: event.now + NOTIFICATION_RETRY_DELAY_MS,
        lastError: "Notification could not be queued. Scheduled retry pending.",
      };
    case "EXHAUSTED":
      if (
        (state.status !== "unconfigured" && state.status !== "queueError") ||
        state.attempts < MAX_NOTIFICATION_ATTEMPTS
      )
        return state;
      return {
        status: "failed",
        attempts: state.attempts,
        checkAt: state.checkAt,
        lastError:
          "Notification could not be queued after five attempts. The enquiry is saved.",
      };
    case "WEBHOOK_EVENT":
      if (
        event.eventType === "email.bounced" ||
        event.eventType === "email.complained" ||
        event.eventType === "email.failed"
      ) {
        return {
          status: "failed",
          ...("emailId" in state && state.emailId
            ? { emailId: state.emailId }
            : {}),
          attempts: state.attempts,
          checkAt: state.checkAt,
          lastError: "Owner email failed, bounced or was marked as spam.",
        };
      }
      if (
        event.eventType === "email.delivered" &&
        (state.status === "queued" || state.status === "sent")
      ) {
        return {
          status: "delivered",
          emailId: state.emailId,
          attempts: state.attempts,
          checkAt: state.checkAt,
        };
      }
      if (event.eventType === "email.sent" && state.status === "queued") {
        return {
          status: "sent",
          emailId: state.emailId,
          attempts: state.attempts,
          checkAt: state.checkAt,
        };
      }
      return state;
    case "STATUS_POLLED": {
      if (state.status !== "queued") return state;
      const checkAt = event.now + NOTIFICATION_RETRY_DELAY_MS;
      if (event.providerStatus === "failed")
        return {
          status: "failed",
          emailId: state.emailId,
          attempts: state.attempts,
          checkAt,
          lastError:
            "Owner email was not delivered. Review the email service status.",
        };
      return {
        status: event.providerStatus,
        emailId: state.emailId,
        attempts: state.attempts,
        checkAt,
      };
    }
  }
}
