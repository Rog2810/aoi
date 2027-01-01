import { describe, expect, it } from "vitest";
import { clearAllData, isEmptyData } from "../../src/core/commands/data";
import { arrangeLayout, createLayout, deleteLayout, openLayout, renameLayout, setHomeLayout } from "../../src/core/commands/layouts";
import { activeLayout, addWidget, COLS, dropWidget, homeLayout, layoutProblem, moveWidget, nudgeWidget, resizeWidget, ROWS, type Side } from "../../src/core/layout";
import type { PlacedWidget } from "../../src/core/model";
import { emptySnapshot } from "../../src/core/snapshot";
import { err, ok } from "./helpers";

const p = (widget: string, x: number, y: number, w: number, h: number): PlacedWidget => ({ widget, x, y, w, h });
const min = () => ({ w: 4, h: 4 });
const box = (list: PlacedWidget[] | null, id: string) => {
  const b = list?.find((x) => x.widget === id);
  return b && [b.x, b.y, b.w, b.h];
};

describe("moving", () => {
  it("lands in free space, kept on the page", () => {
    const l = [p("a", 0, 0, 6, 6)];
    expect(box(moveWidget(l, "a", { x: 10, y: 5 }, { x: 12, y: 6 }, min), "a")).toEqual([10, 5, 6, 6]);
    expect(box(moveWidget(l, "a", { x: 40, y: -5 }, { x: 23, y: 0 }, min), "a")).toEqual([COLS - 6, 0, 6, 6]);
  });
  it("swaps places when dropped on another widget, each keeping its size", () => {
    const l = [p("a", 0, 0, 12, 16), p("b", 12, 0, 6, 8)];
    const next = moveWidget(l, "a", { x: 8, y: 0 }, { x: 14, y: 2 }, min);
    expect(box(next, "a")).toEqual([6, 0, 12, 16]);
    expect(box(next, "b")).toEqual([0, 0, 6, 8]);
    const stacked = nudgeWidget([p("a", 0, 0, 8, 10), p("b", 0, 10, 8, 6)], "a", 0, 1, min);
    expect(box(stacked, "a")).toEqual([0, 6, 8, 10]);
    expect(box(stacked, "b")).toEqual([0, 0, 8, 6]);
  });
  it("trims a swap on a full page instead of handing over the other's size", () => {
    // "Same as Home": the calendar and the agenda change places.
    const l = [p("cal", 0, 0, 12, 10), p("ses", 0, 10, 6, 6), p("rem", 6, 10, 6, 6), p("age", 12, 0, 6, 16), p("tb", 18, 0, 6, 16)];
    const next = moveWidget(l, "cal", { x: 9, y: 3 }, { x: 15, y: 8 }, min);
    expect(box(next, "cal")).toEqual([6, 0, 12, 10]);
    expect(box(next, "age")).toEqual([0, 0, 6, 10]);
    expect(next!.filter((x) => ["ses", "rem", "tb"].includes(x.widget))).toEqual([l[1], l[2], l[4]]);
  });
  it("refuses a swap that would make either one too small", () => {
    const l = [p("a", 0, 0, 6, 16), p("b", 6, 0, 6, 8), p("c", 6, 8, 6, 8)];
    expect(moveWidget(l, "a", { x: 6, y: 0 }, { x: 8, y: 2 }, min)).not.toBeNull();
    expect(moveWidget(l, "a", { x: 6, y: 0 }, { x: 8, y: 2 }, (id) => (id === "a" ? { w: 4, h: 9 } : { w: 4, h: 4 }))).toBeNull();
  });
  it("is trimmed to fit a gap, but not below its minimum", () => {
    const l = [p("a", 0, 0, 8, 6), p("b", 8, 0, 8, 16)];
    expect(box(moveWidget(l, "a", { x: 14, y: 2 }, { x: 18, y: 4 }, min), "a")).toEqual([16, 2, 6, 6]);
    expect(moveWidget(l, "a", { x: 14, y: 2 }, { x: 18, y: 4 }, () => ({ w: 8, h: 4 }))).toBeNull();
  });
  it("steps with the arrow keys, swapping with what is in the way", () => {
    const l = [p("a", 0, 0, 6, 6), p("b", 7, 0, 6, 6)];
    const once = nudgeWidget(l, "a", 1, 0, min)!;
    expect(box(once, "a")).toEqual([1, 0, 6, 6]);
    expect(box(nudgeWidget(once, "a", 1, 0, min), "a")).toEqual([7, 0, 6, 6]);
    expect(nudgeWidget(l, "a", -1, 0, min)).toBeNull();
  });
});

describe("resizing", () => {
  it("squeezes the neighbour, down to its minimum", () => {
    const l = [p("a", 0, 0, 12, 16), p("b", 12, 0, 12, 16)];
    expect(resizeWidget(l, "a", "right", 15, min)).toEqual([p("a", 0, 0, 15, 16), p("b", 15, 0, 9, 16)]);
    expect(box(resizeWidget(l, "a", "right", 24, min), "a")).toEqual([0, 0, 20, 16]);
    expect(resizeWidget(l, "b", "left", 9, min)).toEqual([p("a", 0, 0, 9, 16), p("b", 9, 0, 15, 16)]);
    expect(box(resizeWidget(l, "b", "left", -5, min), "a")).toEqual([0, 0, 4, 16]);
  });
  it("stops at its own minimum and at the page's edge, leaving widgets that aren't beside it alone", () => {
    const l = [p("a", 0, 0, 8, 8), p("b", 0, 10, 8, 6), p("c", 12, 0, 8, 8)];
    expect(box(resizeWidget(l, "a", "right", 1, min), "a")).toEqual([0, 0, 4, 8]);
    expect(resizeWidget(l, "b", "right", 99, min)).toEqual([l[0], p("b", 0, 10, COLS, 6), l[2]]);
    expect(box(resizeWidget(l, "b", "top", 5, min), "a")).toEqual([0, 0, 8, 5]);
    expect(box(resizeWidget(l, "a", "bottom", 12, min), "b")).toEqual([0, 12, 8, 4]);
  });
});

describe("adding", () => {
  const size = { w: 8, h: 8 };
  it("takes the first free spot, smaller if it has to be", () => {
    expect(box(addWidget([], "a", size, min), "a")).toEqual([0, 0, 8, 8]);
    expect(box(addWidget([p("a", 0, 0, 18, 16)], "b", size, min), "b")).toEqual([18, 0, 6, 8]);
  });
  it("splits the biggest widget on a full page, and gives up when nobody can spare the room", () => {
    const next = addWidget([p("a", 0, 0, 16, 16), p("b", 16, 0, 8, 16)], "c", size, min);
    expect(box(next, "a")).toEqual([0, 0, 8, 16]);
    expect(box(next, "c")).toEqual([8, 0, 8, 16]);
    expect(addWidget([p("a", 0, 0, 24, 16)], "b", size, () => ({ w: 13, h: 9 }))).toBeNull();
  });
  it("dropped on a widget, takes the side nearest the pointer", () => {
    const l = [p("a", 0, 0, 24, 16)];
    expect(box(dropWidget(l, "b", size, { x: 1, y: 8 }, min), "b")).toEqual([0, 0, 8, 16]);
    expect(box(dropWidget(l, "b", size, { x: 12, y: 15 }, min), "b")).toEqual([0, 8, 24, 8]);
  });
  it("dropped in a gap, is centred on the pointer and trimmed", () => {
    expect(box(dropWidget([], "b", size, { x: 12, y: 8 }, min), "b")).toEqual([8, 4, 8, 8]);
    expect(box(dropWidget([p("a", 0, 0, 10, 16)], "b", size, { x: 12, y: 8 }, min), "b")).toEqual([10, 4, 6, 8]);
  });
  it("won't add the same widget twice", () => {
    expect(addWidget([p("a", 0, 0, 4, 4)], "a", size, min)).toBeNull();
    expect(dropWidget([p("a", 0, 0, 4, 4)], "a", size, { x: 10, y: 10 }, min)).toBeNull();
  });
});

it("whatever you do, widgets never overlap, leave the page or get too small, and moving never makes one bigger", () => {
  // A fixed sequence of pseudo-random moves, so a failure can be repeated.
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const names = ["a", "b", "c", "d", "e", "f"];
  const minOf = (id: string) => ({ w: 3 + names.indexOf(id), h: 4 + (names.indexOf(id) % 3) });
  const sides: Side[] = ["left", "right", "top", "bottom"];
  let list: PlacedWidget[] = [];
  let changes = 0;
  for (let i = 0; i < 6000; i++) {
    const id = names[rnd(6)];
    const at = { x: rnd(COLS), y: rnd(ROWS) };
    const kind = rnd(6);
    const next = [
      () => addWidget(list, id, { w: 10, h: 8 }, minOf),
      () => dropWidget(list, id, { w: 10, h: 8 }, at, minOf),
      () => moveWidget(list, id, { x: rnd(40) - 8, y: rnd(30) - 8 }, at, minOf),
      () => nudgeWidget(list, id, rnd(3) - 1, rnd(3) - 1, minOf),
      () => resizeWidget(list, id, sides[rnd(4)], rnd(30) - 3, minOf),
      () => (rnd(4) ? null : list.filter((x) => x.widget !== id)),
    ][kind]();
    if (!next) continue;
    if (next.length !== list.length || next.some((x, n) => x.x !== list[n].x || x.y !== list[n].y || x.w !== list[n].w || x.h !== list[n].h)) changes++;
    const small = next.some((x) => x.w < minOf(x.widget).w || x.h < minOf(x.widget).h);
    const moved = kind === 2 || kind === 3;
    const grown = moved && next.some((x, n) => x.w > list[n].w || x.h > list[n].h);
    if (small || grown || layoutProblem(next)) throw new Error(`Step ${i}: ${JSON.stringify({ list, next })}`);
    list = next;
  }
  expect(changes).toBeGreaterThan(1000);
});

describe("layouts", () => {
  const two = () => {
    let s = ok(emptySnapshot(), createLayout, { id: "focus", name: " Focus ", widgets: [p("a", 0, 0, 4, 4)] });
    s = ok(s, createLayout, { id: "review", name: "Review", widgets: [] });
    return s;
  };
  it("creates one after the others and opens it", () => {
    const s = two();
    expect(s.layouts.map((l) => l.name)).toEqual(["Focus", "Review"]);
    expect(activeLayout(s)?.id).toBe("review");
    expect(activeLayout(ok(s, openLayout, { id: "focus" }))?.id).toBe("focus");
  });
  it("needs a name of its own", () => {
    const s = two();
    expect(err(s, createLayout, { id: "x", name: " ", widgets: [] }).fields?.name).toMatch(/name/);
    expect(err(s, renameLayout, { id: "review", name: "focus" }).fields?.name).toMatch(/already/);
    expect(ok(s, renameLayout, { id: "review", name: "REVIEW" }).layouts[1].name).toBe("REVIEW");
  });
  it("refuses an arrangement that overlaps or leaves the page", () => {
    const s = two();
    expect(err(s, arrangeLayout, { id: "focus", widgets: [p("a", 0, 0, 4, 4), p("b", 3, 3, 4, 4)] }).error).toMatch(/overlap/);
    expect(err(s, arrangeLayout, { id: "focus", widgets: [p("a", 22, 0, 4, 4)] }).error).toMatch(/fit/);
    expect(err(s, arrangeLayout, { id: "focus", widgets: [p("a", 0, 0, 4, 4), p("a", 8, 0, 4, 4)] }).error).toMatch(/once/);
    expect(ok(s, arrangeLayout, { id: "focus", widgets: [] }).layouts[0].widgets).toEqual([]);
  });
  it("deleting the open one opens a neighbour; deleting the last leaves none", () => {
    let s = ok(two(), deleteLayout, { id: "review" });
    expect(activeLayout(s)?.id).toBe("focus");
    s = ok(s, deleteLayout, { id: "focus" });
    expect(activeLayout(s)).toBeUndefined();
    expect(s.settings.layoutId).toBeNull();
  });
  it("one can take Home's place until it is taken back or deleted", () => {
    const s = two();
    expect(homeLayout(s)).toBeUndefined();
    const home = ok(s, setHomeLayout, { id: "focus" });
    expect(homeLayout(home)?.id).toBe("focus");
    expect(activeLayout(home)?.id).toBe("review");
    expect(homeLayout(ok(home, setHomeLayout, { id: null }))).toBeUndefined();
    expect(homeLayout(ok(home, deleteLayout, { id: "review" }))?.id).toBe("focus");
    const gone = ok(home, deleteLayout, { id: "focus" });
    expect(gone.settings).toMatchObject({ homeLayoutId: null, layoutId: "review" });
    expect(err(s, setHomeLayout, { id: "nope" }).error).toMatch(/no longer exists/);
    // Deleted on another device: the setting still names it, but Home is the original one.
    expect(homeLayout({ ...home, layouts: [] })).toBeUndefined();
  });
  it("are kept when all data is cleared, and don't count as data", () => {
    const s = ok(two(), clearAllData, undefined);
    expect(s.layouts).toHaveLength(2);
    expect(activeLayout(s)?.id).toBe("review");
    expect(isEmptyData(s)).toBe(true);
  });
});
