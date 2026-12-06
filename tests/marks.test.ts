import { describe, expect, it } from "vitest";
import { MAX_SHOWN, figureArcPath, figurePoints, figureStep, figureWidth, marksText, routePath, rowPoints, rowWidth, windowStart, type MarkState } from "@/ui/marks";

const run = (spec: string): MarkState[] =>
  [...spec].map((c) => ({ d: "done", m: "missed", l: "live", s: "sched", w: "wait" })[c] as MarkState);

describe("windowStart: which session a long task's window opens on", () => {
  it("opens on the first session when all of them fit", () => {
    expect(windowStart(run("ddddss"))).toBe(0);
  });
  it("opens two before the next one to do: ten sessions with 1-5 done or missed show 4-9", () => {
    expect(windowStart(run("ddmddsswww"))).toBe(3);
  });
  it("counts a started session as the next one to do", () => {
    expect(windowStart(run("dddddddlss"))).toBe(4);
  });
  it("never opens past the last full window", () => {
    expect(windowStart(run("ddddddddds"))).toBe(10 - MAX_SHOWN);
    expect(windowStart(run("dddddddddd"))).toBe(10 - MAX_SHOWN);
  });
  it("never opens before the first session", () => {
    expect(windowStart(run("dsssssssss"))).toBe(0);
  });
});

describe("mark geometry", () => {
  it("puts row marks 11 px apart inside the row", () => {
    const pts = rowPoints(8, "zigzag");
    expect(pts[1].x - pts[0].x).toBe(11);
    expect(rowWidth(8)).toBe(pts[7].x + pts[0].x);
    for (const p of [...pts, ...rowPoints(8, "arc")]) expect(p.y).toBeGreaterThan(4);
  });
  it("fits six figure marks to the view and lays more out past it", () => {
    expect(figureWidth(300, 4)).toBe(300);
    expect(figureWidth(300, 10)).toBeGreaterThan(300);
    const pts = figurePoints(10, 300, "zigzag");
    expect(pts[1].x - pts[0].x).toBeCloseTo(figureStep(300, 10));
    expect(pts[5].x).toBeCloseTo(300 - 14); // the sixth sits at the view's right edge
  });
  it("joins marks in order with the theme's line", () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 5 }];
    expect(routePath(pts, "straight")).toBe("M0 0L10 5");
    expect(routePath(pts, "right-angle")).toBe("M0 0H5V5H10");
    expect(routePath(pts, "curved")).toBe("M0 0C5 0 5 5 10 5");
    expect(routePath([pts[0]], "straight")).toBe("");
  });
});

describe("marksText", () => {
  it("says the same as the drawing in words", () => {
    expect(marksText(run("ddddmsssss"))).toBe("4 of 10 sessions done");
    expect(marksText(run("s"))).toBe("0 of 1 session done");
  });
});

describe("the figure's arc", () => {
  it("puts every mark on the drawn curve", () => {
    const w = 320;
    // The drawn curve: a quadratic from (5.6, 72) through control (160, -12) to (314.4, 72).
    const y = (x: number) => { const u = (x - 5.6) / (w - 11.2); return (1 - u) ** 2 * 72 + 2 * u * (1 - u) * -12 + u ** 2 * 72; };
    for (const k of [1, 2, 4, 6]) for (const p of figurePoints(k, w, "arc")) expect(p.y).toBeCloseTo(y(p.x), 6);
    expect(figureArcPath(w)).toBe("M0 72H320M5.6 72Q160 -12 314.4 72");
  });
});
