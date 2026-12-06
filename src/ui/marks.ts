/**
 * Session marks: a task's sessions drawn as one mark per session, joined by a line in session order.
 * This file is the geometry only (pure, so it is easy to test); SessionMarks.tsx draws it, and each theme picks
 * the mark's shape, the joining line and the route (ui/themes/registry.ts) and the colours (CSS tokens --mk-*).
 */
import type { SessionState } from "@/core/derive";

export type MarkState = "done" | "live" | "sched" | "missed" | "wait";
export type MarkShape = "circle" | "square" | "diamond" | "star";
export type MarkLine = "straight" | "curved" | "right-angle" | "dashed";
/** zigzag: marks step up and down along the row. arc: they rise and set along an arc over a horizon. */
export type MarkRoute = "zigzag" | "arc";
export interface MarkStyle { shape: MarkShape; line: MarkLine; route: MarkRoute }

export interface Point { x: number; y: number }

/** How a session's state is drawn. Dropped sessions (removed when their task was completed) aren't drawn. */
export const MARK_OF: Record<SessionState, MarkState | null> = {
  done: "done", started: "live", scheduled: "sched", missed: "missed", waiting: "wait", dropped: null,
};

/** At most this many sessions show at once; a task with more becomes a window that scrolls sideways. */
export const MAX_SHOWN = 6;

/**
 * Which session a window opens on: two before the next one to do (started, scheduled or waiting), so a long task
 * shows where it is rather than session 1. A ten-session task with 1-5 done or missed opens on 4-9 (index 3).
 */
export function windowStart(states: MarkState[]): number {
  const k = states.length;
  if (k <= MAX_SHOWN) return 0;
  const next = states.findIndex((s) => s === "live" || s === "sched" || s === "wait");
  return Math.max(0, Math.min((next < 0 ? k : next) - 2, k - MAX_SHOWN));
}

/** The small row beside a due date: 11 px apart, 15 px tall (the window clips, so marks keep clear of its edges). */
export const ROW = { step: 11, pad: 5, height: 15 } as const;
/** The larger drawing in the task panel, with S1, S2... under each mark. */
export const FIGURE = { pad: 14, height: 86 } as const;

const ZIG = [9, 5, 10, 6, 10, 5]; // row heights, repeating
const FIG_ZIG = [58, 22, 46, 14, 62, 30];

/** Width of the row drawing for k sessions (all of them; the window shows six). */
export const rowWidth = (k: number): number => 2 * ROW.pad + Math.max(0, k - 1) * ROW.step;

/** Where each of k marks sits in the row. */
export function rowPoints(k: number, route: MarkRoute): Point[] {
  return Array.from({ length: k }, (_, i) => {
    const x = ROW.pad + i * ROW.step;
    if (route === "zigzag") return { x, y: ZIG[i % ZIG.length] };
    const t = k === 1 ? 0.5 : i / (k - 1);
    return { x, y: k === 1 ? 7 : 10 - 20 * t * (1 - t) };
  });
}

/** Spacing between marks in the figure, so that six fill a view `view` px wide. */
export const figureStep = (view: number, k: number): number => (view - 2 * FIGURE.pad) / Math.max(1, Math.min(k, MAX_SHOWN) - 1);

/** Total width of the figure for k sessions in a view `view` px wide (wider than the view when k > 6). */
export const figureWidth = (view: number, k: number): number => (k <= MAX_SHOWN ? view : 2 * FIGURE.pad + (k - 1) * figureStep(view, k));

/**
 * The figure's arc (route "arc"): a horizon at y = 72 and one quadratic curve from just inside its left end, up
 * over the drawing, to just inside its right end. Marks are placed on this same curve, so they sit on the line.
 */
const ARC = { base: 72, top: -12, inset: 5.6 } as const;
const onArc = (w: number, u: number): Point => {
  const x0 = ARC.inset;
  const x1 = w - ARC.inset;
  // A quadratic Bezier whose control point sits halfway across: x moves evenly with u, and y follows the curve.
  return { x: x0 + u * (x1 - x0), y: (1 - u) ** 2 * ARC.base + 2 * u * (1 - u) * ARC.top + u ** 2 * ARC.base };
};

/** The figure's arc and horizon as an SVG path, for a figure `w` px wide. */
export const figureArcPath = (w: number): string =>
  `M0 ${ARC.base}H${w}M${ARC.inset} ${ARC.base}Q${w / 2} ${ARC.top} ${w - ARC.inset} ${ARC.base}`;

/** Where each of k marks sits in the figure. */
export function figurePoints(k: number, view: number, route: MarkRoute): Point[] {
  const w = figureWidth(view, k);
  if (route === "arc") {
    // From a little after sunrise to a little before sunset, evenly along the arc.
    return Array.from({ length: k }, (_, i) => onArc(w, k === 1 ? 0.5 : 0.12 + 0.76 * (i / (k - 1))));
  }
  if (k === 1) return [{ x: w / 2, y: FIG_ZIG[0] }];
  return Array.from({ length: k }, (_, i) => {
    const t = i / (k - 1);
    return { x: FIGURE.pad + t * (w - 2 * FIGURE.pad), y: FIG_ZIG[i % FIG_ZIG.length] };
  });
}

/** The line joining the marks, as an SVG path. */
export function routePath(points: Point[], line: MarkLine): string {
  if (points.length < 2) return "";
  return points
    .map((p, i) => {
      if (i === 0) return `M${p.x} ${p.y}`;
      const q = points[i - 1];
      if (line === "curved") {
        const mx = (q.x + p.x) / 2;
        return `C${mx} ${q.y} ${mx} ${p.y} ${p.x} ${p.y}`;
      }
      // A step in the middle of the gap, so the vertical run never crosses a mark or its label.
      if (line === "right-angle") return `H${(q.x + p.x) / 2}V${p.y}H${p.x}`;
      return `L${p.x} ${p.y}`;
    })
    .join("");
}

/** The outline of one mark of size s centred on (x, y), as SVG polygon points (circle and square are drawn natively). */
export function polygon(shape: "diamond" | "star", x: number, y: number, s: number): string {
  const h = shape === "diamond" ? s * 0.65 : s * 0.8;
  const pts: [number, number][] =
    shape === "diamond"
      ? [[0, -h], [h, 0], [0, h], [-h, 0]]
      : [[0, -h], [h * 0.24, -h * 0.24], [h, 0], [h * 0.24, h * 0.24], [0, h], [-h * 0.24, h * 0.24], [-h, 0], [-h * 0.24, -h * 0.24]];
  return pts.map(([dx, dy]) => `${(x + dx).toFixed(2)},${(y + dy).toFixed(2)}`).join(" ");
}

/** What screen readers hear instead of the drawing: "4 of 10 sessions done". */
export const marksText = (states: MarkState[]): string =>
  `${states.filter((s) => s === "done").length} of ${states.length} ${states.length === 1 ? "session" : "sessions"} done`;
