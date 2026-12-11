"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Interest } from "@/lib/site-config";
import { useEnquiry } from "./enquiry-provider";
import { track } from "@/lib/analytics";
import { Arrow } from "./icons";

export function EnquiryLink({
  interest,
  children,
  className = "button",
}: {
  interest: Interest;
  children: React.ReactNode;
  className?: string;
}) {
  const { setInterest } = useEnquiry();
  const pathname = usePathname();
  const focusFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (focusFrame.current !== null)
        cancelAnimationFrame(focusFrame.current);
    },
    [],
  );
  return (
    <Link
      href={`/?interest=${interest}#enquire`}
      className={className}
      onClick={() => {
        setInterest(interest);
        track("cta_click", { interest, placement: "service" });
        if (pathname === "/") {
          if (focusFrame.current !== null)
            cancelAnimationFrame(focusFrame.current);
          focusFrame.current = requestAnimationFrame(() => {
            focusFrame.current = null;
            document.getElementById("enquire")?.focus({ preventScroll: true });
          });
        }
      }}
    >
      {children}
      <Arrow diagonal />
    </Link>
  );
}
