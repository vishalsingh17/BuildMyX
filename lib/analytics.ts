import { siteConfig, type Interest } from "./site-config";
import { collectorDestination } from "./analytics-destination";
import { resolveAnalyticsRoute } from "./analytics-machine";

export type AnalyticsEvent =
  | "page_view"
  | "service_view"
  | "cta_click"
  | "enquiry_start"
  | "enquiry_submitted"
  | "enquiry_copy"
  | "booking_click"
  | "example_run"
  | "resource_download";
type Props = { interest?: Interest; placement?: string; resource?: string };
const events: AnalyticsEvent[] = [
  "page_view",
  "service_view",
  "cta_click",
  "enquiry_start",
  "enquiry_submitted",
  "enquiry_copy",
  "booking_click",
  "example_run",
  "resource_download",
];

const allowedLabels: Record<string, readonly string[]> = {
  interest: ["ai", "learning", "hiring", "developer"],
  placement: ["hero", "home_service", "service", "contact"],
  resource: [
    "reporting_pipeline",
    "checked_report",
    "sample_inputs",
    "employer_brief",
    "reporting_readiness",
  ],
};
const allowedPaths = new Set([
  "/",
  "/services/ai/",
  "/services/career/",
  "/services/team/",
  "/developers/",
  "/privacy/",
  "/projects/",
  "/projects/reporting-pipeline/",
  "/resources/hiring-brief/",
  "/resources/reporting-readiness/",
]);

export function isAnalyticsEvent(value: string): value is AnalyticsEvent {
  return events.includes(value as AnalyticsEvent);
}

/** No input values or URL query strings enter the event properties. */
export function analyticsPayload(
  event: AnalyticsEvent,
  path: string,
  props: Props = {},
) {
  return {
    event,
    path: allowedPaths.has(path) ? path : "/other",
    ...Object.fromEntries(
      Object.entries(props).filter(
        ([key, value]) =>
          typeof value === "string" && !!allowedLabels[key]?.includes(value),
      ),
    ),
  };
}

function privacyBlocked() {
  return (
    navigator.doNotTrack === "1" ||
    !!(navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl
  );
}
function collect(payload: ReturnType<typeof analyticsPayload>, endpoint?: string) {
  const destination = endpoint ?? collectorDestination(siteConfig.analyticsEndpoint);
  if (!destination || !siteConfig.analyticsEnabled || privacyBlocked()) return;
  void fetch(destination, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    body: JSON.stringify(payload),
  }).catch(() => {});
}
export function track(event: AnalyticsEvent, props: Props = {}) {
  const isBrowser = typeof window !== "undefined";
  const route = resolveAnalyticsRoute({
    isBrowser,
    knownEvent: events.includes(event),
    privacyBlocked: isBrowser ? privacyBlocked() : false,
    analyticsEnabled: siteConfig.analyticsEnabled,
    posthogToken: siteConfig.posthogToken,
    posthogHost: siteConfig.posthogHost,
    analyticsEndpoint: siteConfig.analyticsEndpoint,
  });
  if (route.kind === "blocked") return;
  const payload = analyticsPayload(event, window.location.pathname, props);
  window.dispatchEvent(
    new CustomEvent("buildmyx:analytics", { detail: payload }),
  );
  if (route.kind === "localOnly") return;
  if (route.kind === "posthog") {
    void import("./posthog-client")
      .then(({ capturePosthog }) => capturePosthog(payload))
      .catch(() => {
        if (route.collectorFallback) collect(payload, route.collectorFallback);
      });
    return;
  }
  collect(payload, route.endpoint);
}
