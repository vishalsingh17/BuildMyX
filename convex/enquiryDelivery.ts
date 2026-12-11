import { v } from "convex/values";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { components, internal } from "./_generated/api";
import {
  claimDelivery,
  deliveryFromRecord,
  deliveryPatch,
  nextRateKeyExpiry,
  transitionDelivery,
  type DeliveryLeaseEvent,
} from "../lib/delivery-machine";

const limits = new RateLimiter(components.rateLimiter, {
  enquiries: { kind: "fixed window", rate: 5, period: 10 * MINUTE, start: 0 },
  newEnquiryKeys: {
    kind: "fixed window",
    rate: 1000,
    period: 10 * MINUTE,
    start: 0,
  },
});
const claimResult = v.union(
  v.object({ tag: v.literal("acquired"), ownerAccepted: v.boolean() }),
  v.object({ tag: v.literal("complete"), confirmationSent: v.boolean() }),
  v.object({
    tag: v.union(
      v.literal("pending"),
      v.literal("conflict"),
      v.literal("expired"),
    ),
  }),
);
const identity = { id: v.string(), token: v.string() };

async function recordFor(ctx: MutationCtx, id: string) {
  return ctx.db
    .query("enquiryDeliveries")
    .withIndex("by_submissionId", (q) => q.eq("submissionId", id))
    .unique();
}

async function applyLeaseTransition(
  ctx: MutationCtx,
  id: string,
  event: DeliveryLeaseEvent,
) {
  const record = await recordFor(ctx, id);
  if (!record) return false;
  const { next, accepted } = transitionDelivery(
    deliveryFromRecord(record),
    event,
  );
  if (!accepted || !next) return false;
  await ctx.db.patch("enquiryDeliveries", record._id, deliveryPatch(next));
  return true;
}

export const allow = internalMutation({
  args: { key: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { key }) => {
    const record = await ctx.db
      .query("enquiryRateKeys")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    const expiresAt = nextRateKeyExpiry(Date.now());
    if (record)
      await ctx.db.patch("enquiryRateKeys", record._id, { expiresAt });
    else {
      if (!(await limits.limit(ctx, "newEnquiryKeys")).ok) return false;
      await ctx.db.insert("enquiryRateKeys", { key, expiresAt });
    }
    return (await limits.limit(ctx, "enquiries", { key })).ok;
  },
});

export const claim = internalMutation({
  args: { ...identity, payloadHash: v.string() },
  returns: claimResult,
  handler: async (ctx, { id, payloadHash, token }) => {
    const now = Date.now();
    const record = await recordFor(ctx, id);
    const transition = claimDelivery(
      record ? deliveryFromRecord(record) : null,
      { payloadHash, token, now },
    );
    if (transition.action === "insert") {
      await ctx.db.insert("enquiryDeliveries", {
        submissionId: id,
        payloadHash: transition.next.payloadHash,
        ...deliveryPatch(transition.next),
        expiresAt: transition.next.expiresAt,
      });
    } else if (transition.action === "patch" && record) {
      await ctx.db.patch(
        "enquiryDeliveries",
        record._id,
        deliveryPatch(transition.next),
      );
    }
    return transition.outcome;
  },
});

export const acceptOwner = internalMutation({
  args: { ...identity, providerId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { id, token, providerId }) =>
    applyLeaseTransition(ctx, id, {
      type: "ACCEPT_OWNER",
      token,
      providerId,
      now: Date.now(),
    }),
});

export const complete = internalMutation({
  args: { ...identity, confirmationSent: v.boolean() },
  returns: v.boolean(),
  handler: async (ctx, { id, token, confirmationSent }) =>
    applyLeaseTransition(ctx, id, {
      type: "COMPLETE",
      token,
      confirmationSent,
    }),
});

export const uncertain = internalMutation({
  args: identity,
  returns: v.boolean(),
  handler: async (ctx, { id, token }) =>
    applyLeaseTransition(ctx, id, { type: "UNCERTAIN", token }),
});

export const cleanup = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const deliveries = await ctx.db
      .query("enquiryDeliveries")
      .withIndex("by_expiresAt", (q) => q.lte("expiresAt", now))
      .take(100);
    for (const record of deliveries)
      await ctx.db.delete("enquiryDeliveries", record._id);
    const keys = await ctx.db
      .query("enquiryRateKeys")
      .withIndex("by_expiresAt", (q) => q.lte("expiresAt", now))
      .take(100);
    for (const record of keys) {
      await limits.reset(ctx, "enquiries", { key: record.key });
      await ctx.db.delete("enquiryRateKeys", record._id);
    }
    if (deliveries.length === 100 || keys.length === 100)
      await ctx.scheduler.runAfter(0, internal.enquiryDelivery.cleanup, {});
    return null;
  },
});
