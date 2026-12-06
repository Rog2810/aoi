"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useSnapshot } from "@/store/react";
import {
  FIGURE, MARK_OF, MAX_SHOWN, ROW, figurePoints, figureStep, figureWidth, marksText, polygon, routePath, rowPoints, rowWidth, windowStart,
  type MarkShape, type MarkState, type MarkStyle, type Point,
} from "./marks";
import type { SessionState } from "@/core/derive";
import { useResolvedLook } from "./themes/useLook";
import s from "./marks.module.css";

export interface MarkItem { number: number; state: MarkState }

/** One mark. Shapes are drawn in SVG, so outlines (and the missed one's dashes) follow the shape exactly. */
function Mark({ shape, p, size, state, half }: { shape: MarkShape; p: Point; size: number; state: MarkState; half: string }) {
  const props = { className: s[state], fill: state === "live" ? `url(#${half})` : undefined };
  if (shape === "circle") return <circle cx={p.x} cy={p.y} r={size / 2} {...props} />;
  if (shape === "square") return <rect x={p.x - size / 2} y={p.y - size / 2} width={size} height={size} rx={1} {...props} />;
  return <polygon points={polygon(shape, p.x, p.y, size)} {...props} />;
}

/** The theme's mark style for the mode in force. */
function useMarkStyle(): MarkStyle {
  const snap = useSnapshot();
  const { theme, mode } = useResolvedLook(snap?.settings);
  return theme.marks[mode];
}

/**
 * Keeps a sideways window on the right sessions: opens it at `start` (px), and marks which edges have more
 * sessions past them so those edges fade. Returns the ref for the scrolling box and its fade state.
 */
function useWindow(start: number, key: string) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setFade({ start: max > 1 && el.scrollLeft > 1, end: max > 1 && el.scrollLeft < max - 1 });
  };
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollLeft = start;
    update();
    // Only when the task (or the window's size) changes; scrolling by hand afterwards is the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { ref, fade, update };
}

function Frame({ wide, children, label, focusable, start, windowKey }: { wide: boolean; children: ReactNode; label?: string; focusable?: boolean; start: number; windowKey: string }) {
  const { ref, fade, update } = useWindow(start, windowKey);
  return (
    <span
      ref={ref}
      className={[s.win, wide && s.more, fade.start && s.fadeStart, fade.end && s.fadeEnd].filter(Boolean).join(" ")}
      onScroll={update}
      data-scroll={wide ? "drag" : undefined}
      // The panel drawing can be focused and scrolled with the arrow keys; it says the same in words.
      tabIndex={focusable && wide ? 0 : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {children}
    </span>
  );
}

/** A task's sessions (as sessionItems gives them) as marks, leaving out dropped ones. */
export const toMarks = (items: { number: number; state: SessionState }[]): MarkItem[] =>
  items.flatMap((i) => {
    const state = MARK_OF[i.state];
    return state ? [{ number: i.number, state }] : [];
  });

/** One mark on its own, for a session list in a theme that draws its list with marks (the registry's listMarks). */
export function SessionMark({ state }: { state: SessionState }) {
  const style = useMarkStyle();
  const half = useId().replace(/:/g, "");
  const mark = MARK_OF[state];
  if (!mark) return null;
  return (
    <svg className={s.one} width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
      <Half id={half} />
      <Mark shape={style.shape} p={{ x: 7, y: 7 }} size={9} state={mark} half={half} />
    </svg>
  );
}

/** The small mark set beside a task's due date. Decorative: the row's own label says "n of k sessions done". */
export function SessionMarksRow({ items, taskId }: { items: MarkItem[]; taskId: string }) {
  const style = useMarkStyle();
  const half = useId().replace(/:/g, "");
  if (items.length === 0) return null;
  const states = items.map((i) => i.state);
  const pts = rowPoints(items.length, style.route);
  const w = rowWidth(items.length);
  const view = rowWidth(Math.min(items.length, MAX_SHOWN));
  const arcPath = style.route === "arc" && items.length > 1 ? `M0 14.5H${w}M${pts[0].x} 10Q${w / 2} 0 ${pts[pts.length - 1].x} 10` : "";
  return (
    <span className={s.rowBox} style={{ width: view }}>
      <Frame wide={items.length > MAX_SHOWN} start={windowStart(states) * ROW.step} windowKey={`${taskId}:${items.length}`}>
        <svg className={s.svg} width={w} height={ROW.height} viewBox={`0 0 ${w} ${ROW.height}`}>
          <Half id={half} />
          <path className={`${s.line} ${style.line === "dashed" ? s.dashed : ""}`} d={arcPath || routePath(pts, style.line)} />
          {items.map((it, i) => <Mark key={it.number} shape={style.shape} p={pts[i]} size={7} state={it.state} half={half} />)}
        </svg>
      </Frame>
    </span>
  );
}

/** The larger drawing in the task panel, labelled S1, S2... It can be focused and scrolled; it reads as "4 of 10 sessions done". */
export function SessionMarksFigure({ items, taskId }: { items: MarkItem[]; taskId: string }) {
  const style = useMarkStyle();
  const half = useId().replace(/:/g, "");
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (items.length === 0) return null;
  const k = items.length;
  const states = items.map((i) => i.state);
  const label = `Sessions drawn in order: ${marksText(states)}.`;
  const w = view ? figureWidth(view, k) : 0;
  const pts = view ? figurePoints(k, view, style.route) : [];
  const path = style.route === "arc" ? `M0 72H${w}M${FIGURE.pad * 0.4} 72Q${w / 2} -12 ${w - FIGURE.pad * 0.4} 72` : routePath(pts, style.line);
  return (
    <div ref={box} className={s.figBox}>
      {view > 0 && (
        <Frame wide={k > MAX_SHOWN} label={label} focusable start={windowStart(states) * figureStep(view, k)} windowKey={`${taskId}:${k}:${Math.round(view)}`}>
          <svg className={s.svg} width={w} height={FIGURE.height} viewBox={`0 0 ${w} ${FIGURE.height}`} aria-hidden="true">
            <Half id={half} />
            <path className={`${s.line} ${style.line === "dashed" ? s.dashed : ""}`} d={path} />
            {items.map((it, i) => (
              <g key={it.number}>
                <Mark shape={style.shape} p={pts[i]} size={11} state={it.state} half={half} />
                <text className={s.fl} x={pts[i].x} y={pts[i].y + 19} textAnchor="middle">S{it.number}</text>
              </g>
            ))}
          </svg>
        </Frame>
      )}
    </div>
  );
}

/** A left-half fill for the mark of the session running now (or paused today). */
function Half({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
        <stop offset="0.5" style={{ stopColor: "var(--mk-live)" }} />
        <stop offset="0.5" style={{ stopColor: "var(--mk-hole)" }} />
      </linearGradient>
    </defs>
  );
}
