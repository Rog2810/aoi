"use client";
import { useEffect } from "react";

/** Production only: a dev-time service worker would serve stale code. The build's id tells sw.js when a new version is out. */
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD}`).catch(() => undefined);
    }
  }, []);
  return null;
}
