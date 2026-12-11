"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { track } from "@/lib/analytics";
import {
  initialRouteTrackerState,
  transitionRouteTracker,
} from "@/lib/analytics-machine";

export function Analytics() {
  const path = usePathname();
  const tracker = useRef(initialRouteTrackerState());
  useEffect(() => {
    const next = transitionRouteTracker(tracker.current, path);
    tracker.current = next.state;
    for (const item of next.events) {
      if (item.event === "service_view")
        track("service_view", { interest: item.interest });
      else track("page_view");
    }
  }, [path]);
  return null;
}
