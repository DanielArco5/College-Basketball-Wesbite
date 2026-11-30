"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeTarget, shotChartTarget } from "@/lib/legacy";

/**
 * Sends an old query-string link to its new path. Renders nothing: it
 * sits on the two pages those links still land on (/ and /shot-chart),
 * reads the parameters in the browser and replaces the URL, so the back
 * button doesn't bounce.
 */
export default function LegacyRedirect({ from }: { from: "home" | "shot-chart" }) {
  const router = useRouter();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const target = from === "home" ? homeTarget(q) : shotChartTarget(q);
    if (target) router.replace(target);
  }, [from, router]);

  return null;
}
