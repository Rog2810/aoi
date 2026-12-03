"use client";
import { useEffect, useState } from "react";
import { useClock, useSnapshot } from "@/store/react";
import { plural } from "./format";
import s from "./boot.module.css";

const SHOW_MS = 1750;
const QUICK_MS = 500; // with reduced motion
const FADE_MS = 450;

/**
 * The start animation, on every launch (a full page load; moving between pages doesn't replay it).
 * It covers the database load, so it stays until the data is ready even if that takes longer.
 * Click or press any key to skip.
 */
export default function Boot() {
  const snap = useSnapshot();
  const clock = useClock();
  const [phase, setPhase] = useState<"on" | "out" | "off">("on");
  const [timeUp, setTimeUp] = useState(false);

  useEffect(() => {
    const quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = setTimeout(() => setTimeUp(true), quick ? QUICK_MS : SHOW_MS);
    return () => clearTimeout(id);
  }, []);
  const ready = Boolean(snap && clock);
  useEffect(() => {
    if (phase === "on" && timeUp && ready) setPhase("out");
  }, [phase, timeUp, ready]);
  useEffect(() => {
    if (phase !== "out") return;
    const id = setTimeout(() => setPhase("off"), FADE_MS);
    return () => clearTimeout(id);
  }, [phase]);
  useEffect(() => {
    if (phase !== "on") return;
    const skip = () => ready && setPhase("out");
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [phase, ready]);

  if (phase === "off") return null;
  const open = snap ? snap.tasks.filter((t) => !t.closed).length : 0;
  const today = clock?.today.replaceAll("-", "/");

  return (
    <button className={`${s.boot} ${phase === "out" ? s.out : ""}`} onClick={() => ready && setPhase("out")} aria-label="Skip the start animation" type="button">
      <span className={s.cross} style={{ left: 40, top: 40 }} aria-hidden="true" />
      <span className={s.cross} style={{ right: 40, bottom: 60 }} aria-hidden="true" />
      <span className={s.center} aria-hidden="true">
        <svg className={s.mark} viewBox="0 0 100 100">
          <path d="M22 4H96V78L78 96H4V22Z" />
          <path d="M34 30H66M34 50H66M34 70H52" />
          <text x="50" y="90" textAnchor="middle">LOGO</text>
        </svg>
        <span className={s.word}>AOI</span>
        <span className={s.line} />
        <span className={s.log}>
          <span style={{ animationDelay: "0.75s" }}>Local database<b>{snap ? "OK" : "…"}</b></span>
          <span style={{ animationDelay: "0.95s" }}>Tasks · {plural(open, "open")}<b>{snap ? "OK" : "…"}</b></span>
          <span style={{ animationDelay: "1.15s" }}>Today · {today ?? "…"}<b>{ready ? "READY" : "…"}</b></span>
        </span>
        <span className={s.bar}><i /></span>
      </span>
      <span className={s.skip} aria-hidden="true">Click anywhere to skip</span>
    </button>
  );
}
