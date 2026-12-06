"use client";
import { useEffect, useState } from "react";
import type { Settings } from "@/core/model";
import { LOOK_KEY, themeOf, type Mode, type ThemeDef } from "./registry";

/** True while the device asks for dark mode. */
export function useSystemDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return dark;
}

/** The theme in the settings, and the mode it shows in ("system" resolved against the device). */
export function useResolvedLook(settings: Settings | undefined): { theme: ThemeDef; mode: Mode } {
  const systemDark = useSystemDark();
  const theme = themeOf(settings?.theme);
  const mode: Mode = settings?.mode === "light" || settings?.mode === "dark" ? settings.mode : systemDark ? "dark" : "light";
  return { theme, mode };
}

/**
 * Puts the saved theme and mode on <html> (data-theme, data-mode), at once and with no reload, and mirrors them
 * to localStorage so the next load sets them before first paint (see lookScript). Until the settings have loaded,
 * <html> keeps what that script set. Used once, by the Shell.
 */
export function useLook(settings: Settings | undefined): { theme: ThemeDef; mode: Mode } {
  const look = useResolvedLook(settings);
  const { theme, mode } = look;
  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.mode = mode;
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify({ theme: theme.id, mode: settings.mode }));
      localStorage.removeItem("aoi.theme"); // the older key, from before themes
    } catch {
      // storage unavailable: the look still applies for this visit
    }
  }, [settings, theme.id, mode]);
  return look;
}
