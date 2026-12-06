"use client";
import type { Mode } from "./registry";
import s from "./backdrop.module.css";

/** A small seeded random generator, so the sky is the same on every visit (and on the server). */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = seeded(7);
/** Positions in % of the window; r in px; a few twinkle. */
const STARS = Array.from({ length: 120 }, (_, i) => ({
  x: rnd() * 100,
  y: rnd() * 100,
  r: rnd() < 0.86 ? 0.5 + rnd() * 0.6 : 1.2 + rnd() * 0.7,
  o: 0.35 + rnd() * 0.55,
  twinkle: i % 9 === 0,
  delay: rnd() * 6,
}));

/**
 * Constellation's decorative layer, fixed behind the page: stars at night, the sun by day (its glow and rays are
 * in the --page-bg token). Hidden from screen readers and never in the way of the pointer.
 */
export default function ConstellationBackdrop({ mode }: { mode: Mode }) {
  return (
    <div className={s.layer} aria-hidden="true">
      {mode === "dark" ? (
        <svg className={s.sky} width="100%" height="100%">
          {STARS.map((st, i) => (
            <circle
              key={i}
              cx={`${st.x}%`}
              cy={`${st.y}%`}
              r={st.r}
              className={st.twinkle ? s.twinkle : undefined}
              style={{ opacity: st.o, animationDelay: `${st.delay}s` }}
            />
          ))}
        </svg>
      ) : (
        <span className={s.sun} />
      )}
    </div>
  );
}
