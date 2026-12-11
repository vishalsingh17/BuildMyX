import assert from "node:assert/strict";
import { test } from "node:test";
import {
  initialPosthogSdkState,
  initialRouteTrackerState,
  posthogSdkReducer,
  resolveAnalyticsRoute,
  transitionRouteTracker,
} from "./analytics-machine";

test("route tracker deduplicates consecutive identical paths and maps service views", () => {
  const s0 = initialRouteTrackerState();
  const r1 = transitionRouteTracker(s0, "/services/ai/");
  assert.deepEqual(r1.events, [
    { event: "page_view" },
    { event: "service_view", interest: "ai" },
  ]);
  const r2 = transitionRouteTracker(r1.state, "/services/ai/");
  assert.deepEqual(r2.events, []);
  const r3 = transitionRouteTracker(r2.state, "/privacy/");
  assert.deepEqual(r3.events, [{ event: "page_view" }]);
});

test("analytics router resolves privacy blocks, local-only, PostHog fallback, and collector", () => {
  assert.deepEqual(
    resolveAnalyticsRoute({
      isBrowser: true,
      knownEvent: true,
      privacyBlocked: true,
      analyticsEnabled: true,
      posthogToken: "phc_valid",
      posthogHost: "https://us.i.posthog.com",
      analyticsEndpoint: "https://collector.example/events",
    }),
    { kind: "blocked" },
  );
  assert.deepEqual(
    resolveAnalyticsRoute({
      isBrowser: true,
      knownEvent: true,
      privacyBlocked: false,
      analyticsEnabled: true,
      posthogToken: "phc_valid",
      posthogHost: "https://us.i.posthog.com",
      analyticsEndpoint: "https://collector.example/events",
    }),
    {
      kind: "posthog",
      collectorFallback: "https://collector.example/events",
    },
  );
  assert.deepEqual(
    resolveAnalyticsRoute({
      isBrowser: true,
      knownEvent: true,
      privacyBlocked: false,
      analyticsEnabled: true,
      posthogToken: null,
      posthogHost: null,
      analyticsEndpoint: "https://collector.example/events",
    }),
    { kind: "collector", endpoint: "https://collector.example/events" },
  );
  assert.deepEqual(
    resolveAnalyticsRoute({
      isBrowser: true,
      knownEvent: true,
      privacyBlocked: false,
      analyticsEnabled: false,
      posthogToken: "phc_valid",
      posthogHost: "https://us.i.posthog.com",
      analyticsEndpoint: null,
    }),
    { kind: "localOnly" },
  );
});

test("PostHog SDK state initializes once until reset", () => {
  const s0 = initialPosthogSdkState();
  const s1 = posthogSdkReducer(s0, {
    type: "INITIALIZE",
    host: "https://us.i.posthog.com",
    token: "phc_a",
  });
  assert.deepEqual(s1, {
    tag: "initialized",
    host: "https://us.i.posthog.com",
    token: "phc_a",
  });
  assert.equal(
    posthogSdkReducer(s1, {
      type: "INITIALIZE",
      host: "https://eu.i.posthog.com",
      token: "phc_b",
    }),
    s1,
  );
  assert.deepEqual(posthogSdkReducer(s1, { type: "RESET" }), s0);
});
