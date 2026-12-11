import posthog from "posthog-js";
import {
  posthogDestination,
  posthogEventName,
  posthogOptions,
} from "./posthog-config";
import {
  initialPosthogSdkState,
  posthogSdkReducer,
} from "./analytics-machine";
import { siteConfig } from "./site-config";
import type { analyticsPayload } from "./analytics";

let sdkState = initialPosthogSdkState();

/** Lazy-loaded only when the owner has supplied a public token and matching host. */
export function capturePosthog(payload: ReturnType<typeof analyticsPayload>) {
  if (
    !siteConfig.analyticsEnabled ||
    typeof window === "undefined" ||
    navigator.doNotTrack === "1" ||
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl
  )
    return;
  const destination = posthogDestination(
    siteConfig.posthogToken,
    siteConfig.posthogHost,
  );
  if (!destination) return;
  if (sdkState.tag === "uninitialized") {
    posthog.init(
      destination.token,
      posthogOptions(destination.host, window.location.origin),
    );
    sdkState = posthogSdkReducer(sdkState, {
      type: "INITIALIZE",
      host: destination.host,
      token: destination.token,
    });
  }
  const { event, ...properties } = payload;
  posthog.capture(posthogEventName(event), properties);
}
