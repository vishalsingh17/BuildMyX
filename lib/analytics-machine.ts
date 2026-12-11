import {
  collectorDestination,
  posthogDestination,
} from "./analytics-destination";
import type { Interest } from "./interests";

const serviceRouteInterests: Record<string, Interest> = {
  "/services/ai": "ai",
  "/services/career": "learning",
  "/services/team": "hiring",
  "/developers": "developer",
};

export type RouteTrackerState = {
  lastPath: string | null;
};

export type TrackedRouteEvent =
  | { event: "page_view" }
  | { event: "service_view"; interest: Interest };

export function initialRouteTrackerState(): RouteTrackerState {
  return { lastPath: null };
}

export function transitionRouteTracker(
  state: RouteTrackerState,
  path: string,
): { state: RouteTrackerState; events: TrackedRouteEvent[] } {
  if (state.lastPath === path) return { state, events: [] };
  const interest = serviceRouteInterests[path.replace(/\/$/, "")];
  const events: TrackedRouteEvent[] = [{ event: "page_view" }];
  if (interest) events.push({ event: "service_view", interest });
  return { state: { lastPath: path }, events };
}

export type AnalyticsRoute =
  | { kind: "blocked" }
  | { kind: "localOnly" }
  | { kind: "posthog"; collectorFallback: string | null }
  | { kind: "collector"; endpoint: string };

export function resolveAnalyticsRoute(input: {
  isBrowser: boolean;
  knownEvent: boolean;
  privacyBlocked: boolean;
  analyticsEnabled: boolean;
  posthogToken: string | null;
  posthogHost: string | null;
  analyticsEndpoint: string | null;
}): AnalyticsRoute {
  if (!input.isBrowser || !input.knownEvent || input.privacyBlocked)
    return { kind: "blocked" };
  if (!input.analyticsEnabled) return { kind: "localOnly" };
  const collector = collectorDestination(input.analyticsEndpoint);
  if (posthogDestination(input.posthogToken, input.posthogHost))
    return { kind: "posthog", collectorFallback: collector };
  if (collector) return { kind: "collector", endpoint: collector };
  return { kind: "localOnly" };
}

export type PosthogSdkState =
  | { tag: "uninitialized" }
  | { tag: "initialized"; host: string; token: string };

export type PosthogSdkEvent =
  | { type: "INITIALIZE"; host: string; token: string }
  | { type: "RESET" };

export function initialPosthogSdkState(): PosthogSdkState {
  return { tag: "uninitialized" };
}

export function posthogSdkReducer(
  state: PosthogSdkState,
  event: PosthogSdkEvent,
): PosthogSdkState {
  switch (event.type) {
    case "INITIALIZE":
      if (state.tag === "initialized") return state;
      return { tag: "initialized", host: event.host, token: event.token };
    case "RESET":
      return { tag: "uninitialized" };
  }
}
