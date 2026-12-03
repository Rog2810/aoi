"use client";
import { useEffect, useState } from "react";

/** How long a popup takes to fade out when it closes (matches .is-leaving in design.css). */
export const EXIT_MS = 150;
/** Global class that plays the fade-out. */
export const LEAVING = "is-leaving";

/**
 * Keeps a popup on screen for a moment after it closes, so it can fade out instead of vanishing.
 * `mounted`: render it. `leaving`: it is closing; add LEAVING to its class.
 */
export function useExit(open: boolean, ms = EXIT_MS) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    const id = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(id);
  }, [open, ms]);
  return { mounted: open || mounted, leaving: !open && mounted };
}
