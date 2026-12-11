import { Resend, vOnEmailEventArgs, type EmailId } from "@convex-dev/resend";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { env, internalMutation } from "./_generated/server";
import { prepareEnquiry } from "../lib/enquiry-fields";
import {
  canCancelNotification,
  canEnqueueNotification,
  nextReconcileAction,
  notificationFromRecord,
  notificationPatch,
  notificationReducer,
} from "../lib/notification-machine";

export function emailClient(): Resend {
  return new Resend(components.resend, {
    apiKey: env.RESEND_API_KEY ?? "",
    webhookSecret: env.RESEND_WEBHOOK_SECRET ?? "",
    // Real recipients require an explicit false setting on the chosen deployment.
    testMode: env.ENQUIRY_EMAIL_TEST_MODE !== "false",
    onEmailEvent: internal.enquiryNotifications.onEmailEvent,
  });
}
export const enqueue = internalMutation({
  args: { enquiryId: v.id("enquiries") },
  returns: v.null(),
  handler: async (ctx, { enquiryId }) => {
    const record = await ctx.db.get("enquiries", enquiryId);
    const now = Date.now();
    if (!record || record.notificationEmailId) return null;
    const state = notificationFromRecord(record);
    if (!canEnqueueNotification(state, record.expiresAt, now)) return null;
    if (
      !env.RESEND_API_KEY?.trim() ||
      !env.ENQUIRY_FROM?.trim() ||
      !env.ENQUIRY_TO?.trim()
    ) {
      const next = notificationReducer(state, { type: "CONFIG_MISSING", now });
      await ctx.db.patch("enquiries", enquiryId, notificationPatch(next));
      return null;
    }
    const emailId = await emailClient().sendEmail(ctx, {
      from: env.ENQUIRY_FROM,
      to: env.ENQUIRY_TO,
      subject: "New BuildMyX enquiry",
      text: `${prepareEnquiry(record)}\n\nReference: ${record.reference}\nSaved in your Convex enquiries table.`,
      replyTo: [record.email],
      idempotencyKey: `enquiry-notification:${record._id}`,
    });
    const next = notificationReducer(state, {
      type: "ENQUEUED",
      emailId,
      now,
    });
    await ctx.db.patch("enquiries", enquiryId, notificationPatch(next));
    return null;
  },
});

export const onEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  returns: v.null(),
  handler: async (ctx, { id, event }) => {
    const record = await ctx.db
      .query("enquiries")
      .withIndex("by_notificationEmailId", (q) =>
        q.eq("notificationEmailId", id),
      )
      .unique();
    if (!record) return null;
    const current = notificationFromRecord(record);
    const next = notificationReducer(current, {
      type: "WEBHOOK_EVENT",
      eventType: event.type,
    });
    if (next !== current)
      await ctx.db.patch("enquiries", record._id, notificationPatch(next));
    return null;
  },
});

export const reconcile = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    for (const status of ["unconfigured", "queueError", "queued"] as const) {
      const records = await ctx.db
        .query("enquiries")
        .withIndex("by_notificationStatus_and_notificationCheckAt", (q) =>
          q.eq("notificationStatus", status).lte("notificationCheckAt", now),
        )
        .take(25);
      for (const record of records) {
        const current = notificationFromRecord(record);
        const action = nextReconcileAction(current, record.expiresAt, now);
        if (action === "skip") continue;
        if (action === "poll" && "emailId" in current) {
          const result = await emailClient().status(
            ctx,
            current.emailId as EmailId,
          );
          const failed =
            !result ||
            result.failed ||
            result.bounced ||
            result.complained ||
            result.status === "failed" ||
            result.status === "bounced" ||
            result.status === "cancelled";
          const providerStatus = failed
            ? "failed"
            : result.status === "delivered"
              ? "delivered"
              : result.status === "sent"
                ? "sent"
                : "queued";
          const next = notificationReducer(current, {
            type: "STATUS_POLLED",
            now,
            providerStatus,
          });
          await ctx.db.patch("enquiries", record._id, notificationPatch(next));
        } else if (action === "failExhausted") {
          const next = notificationReducer(current, { type: "EXHAUSTED" });
          await ctx.db.patch("enquiries", record._id, notificationPatch(next));
        } else if (action === "enqueue") {
          try {
            await ctx.runMutation(internal.enquiryNotifications.enqueue, {
              enquiryId: record._id,
            });
          } catch {
            const next = notificationReducer(current, {
              type: "ENQUEUE_FAILED",
              now,
            });
            await ctx.db.patch("enquiries", record._id, notificationPatch(next));
          }
        }
      }
    }
    return null;
  },
});

export const cancel = internalMutation({
  args: { enquiryId: v.id("enquiries") },
  returns: v.null(),
  handler: async (ctx, { enquiryId }) => {
    const record = await ctx.db.get("enquiries", enquiryId);
    if (!record) return null;
    const state = notificationFromRecord(record);
    if (canCancelNotification(state) && "emailId" in state) {
      const emailId = state.emailId as EmailId;
      const status = await emailClient().status(ctx, emailId);
      if (status?.status === "waiting" || status?.status === "queued")
        await emailClient().cancelEmail(ctx, emailId);
    }
    return null;
  },
});

export const cleanupEmailCopies = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.runMutation(components.resend.lib.cleanupOldEmails, {
      olderThan: 7 * 24 * 60 * 60 * 1000,
    });
    await ctx.runMutation(components.resend.lib.cleanupAbandonedEmails, {
      olderThan: 30 * 24 * 60 * 60 * 1000,
    });
    return null;
  },
});
