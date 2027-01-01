/**
 * Where widgets sit on a layout. A layout is a grid of COLS by ROWS cells stretched over the window, so it always
 * fits without scrolling. Everything here is a pure function: a list of placed widgets in, a new list out (or null
 * when it can't be done). Widgets never overlap and never get smaller than their minimum size.
 */
import type { Layout, PlacedWidget } from "./model";
import type { Snapshot } from "./snapshot";

export const COLS = 24;
export const ROWS = 16;

export interface Size { w: number; h: number }
export interface Cell { x: number; y: number }
export type Box = Cell & Size;
export type Side = "left" | "right" | "top" | "bottom";
/** The smallest a widget may be, in cells. */
export type MinOf = (widget: string) => Size;

const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const holds = (b: Box, c: Cell) => c.x >= b.x && c.x < b.x + b.w && c.y >= b.y && c.y < b.y + b.h;
const fits = (b: Size, min: Size) => b.w >= min.w && b.h >= min.h;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });
const put = (list: PlacedWidget[], widget: string, box: Box) => list.map((p) => (p.widget === widget ? { ...p, ...boxOf(box) } : p));
const inside = (b: Box): Box => ({ ...b, x: clamp(b.x, 0, COLS - b.w), y: clamp(b.y, 0, ROWS - b.h) });

/** The layout on show: the one opened last, or the first one if that is gone. */
export const activeLayout = (snap: Snapshot): Layout | undefined => snap.layouts.find((l) => l.id === snap.settings.layoutId) ?? snap.layouts[0];

/** The layout that takes Home's place, or undefined when Home shows its own widgets. */
export const homeLayout = (snap: Snapshot): Layout | undefined => snap.layouts.find((l) => l.id === snap.settings.homeLayoutId);

/** What is wrong with a list of placed widgets, or null when it is fine. Checked before every save. */
export function layoutProblem(list: PlacedWidget[]): string | null {
  for (const p of list) {
    if (![p.x, p.y, p.w, p.h].every(Number.isInteger) || p.w < 1 || p.h < 1 || p.x < 0 || p.y < 0 || p.x + p.w > COLS || p.y + p.h > ROWS) return "A widget doesn't fit on the page.";
  }
  if (new Set(list.map((p) => p.widget)).size !== list.length) return "Each widget can be on a layout once.";
  if (list.some((a, i) => list.slice(i + 1).some((b) => hit(a, b)))) return "Two widgets overlap.";
  return null;
}

/** Reading order: top to bottom, then left to right. */
export const readingOrder = (a: Cell, b: Cell) => a.y - b.y || a.x - b.x;

/**
 * Trims `box` until it clears every widget in `others`, always keeping `at` (the pointer's cell) inside it.
 * Of the sides that would clear a widget, it gives up the one that keeps the most room. `at` must be on a free cell
 * of the box.
 */
function trim(box: Box, others: Box[], at: Cell): Box {
  let b = box;
  for (const o of others) {
    if (!hit(b, o)) continue;
    const cuts: Box[] = [];
    if (at.x < o.x) cuts.push({ ...b, w: o.x - b.x });
    if (at.x >= o.x + o.w) cuts.push({ ...b, x: o.x + o.w, w: b.x + b.w - (o.x + o.w) });
    if (at.y < o.y) cuts.push({ ...b, h: o.y - b.y });
    if (at.y >= o.y + o.h) cuts.push({ ...b, y: o.y + o.h, h: b.y + b.h - (o.y + o.h) });
    b = cuts.reduce((best, c) => (c.w * c.h > best.w * best.h ? c : best));
  }
  return b;
}

/** `box` if it is free, or trimmed to the free room around `at`. Null when that is below the minimum size. */
function settle(box: Box, others: Box[], at: Cell, min: Size): Box | null {
  const b = inside(box);
  const c = { x: clamp(at.x, b.x, b.x + b.w - 1), y: clamp(at.y, b.y, b.y + b.h - 1) }; // rounding can leave the pointer just outside
  if (others.some((o) => holds(o, c))) return null;
  const cut = trim(b, others, c);
  return fits(cut, min) ? cut : null;
}

/** `box`, stretched into the free space around it, up to `size`. It starts on free cells and stays on the page. */
function regrow(box: Box, size: Size, others: Box[]): Box {
  const free = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= COLS && b.y + b.h <= ROWS && !others.some((o) => hit(b, o));
  let b = box;
  for (;;) {
    const next = [
      ...(b.w < size.w ? [{ ...b, w: b.w + 1 }, { ...b, x: b.x - 1, w: b.w + 1 }] : []),
      ...(b.h < size.h ? [{ ...b, h: b.h + 1 }, { ...b, y: b.y - 1, h: b.h + 1 }] : []),
    ].find(free);
    if (!next) return b;
    b = next;
  }
}

/** Where two widgets side by side (or one above the other) go when they change order along that line. */
function reorder(a: Box, b: Box, axis: "x" | "y"): [Box, Box] | null {
  const [at, len, from, span] = axis === "x" ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
  if (b[at] + b[len] <= a[at]) {
    const turned = reorder(b, a, axis);
    return turned && [turned[1], turned[0]];
  }
  if (a[at] + a[len] > b[at]) return null;
  const short = Math.min(a[span], b[span]);
  return [
    { ...a, [at]: b[at] + b[len] - a[len], [from]: b[from], [span]: short },
    { ...b, [at]: a[at], [from]: a[from], [span]: short },
  ];
}

/**
 * Swaps the places of two widgets. Each keeps its own size where there is room and is trimmed where there isn't, but
 * never grows: a bigger size could be one that pulling its edges can't reach.
 */
function swap(list: PlacedWidget[], a: PlacedWidget, b: PlacedWidget, minOf: MinOf): PlacedWidget[] | null {
  const rest = list.filter((p) => p !== a && p !== b);
  const both = { w: Math.min(a.w, b.w), h: Math.min(a.h, b.h) };
  const ways = [reorder(a, b, "x"), reorder(a, b, "y"), [{ x: b.x, y: b.y, ...both }, { x: a.x, y: a.y, ...both }] as [Box, Box]];
  let best: PlacedWidget[] | null = null;
  let most = 0;
  for (const way of ways) {
    if (!way || rest.some((o) => hit(way[0], o) || hit(way[1], o))) continue;
    const mine = regrow(way[0], a, [...rest, way[1]]);
    const theirs = regrow(way[1], b, [...rest, mine]);
    const room = mine.w * mine.h + theirs.w * theirs.h;
    if (room <= most || !fits(mine, minOf(a.widget)) || !fits(theirs, minOf(b.widget))) continue;
    best = put(put(list, a.widget, mine), b.widget, theirs);
    most = room;
  }
  return best;
}

/**
 * Drags a widget so its top left corner is at `to`, with the pointer over the cell `at`. Over free space it lands
 * there, trimmed if the space is tight; over another widget the two swap places. Moving never makes a widget bigger.
 */
export function moveWidget(list: PlacedWidget[], widget: string, to: Cell, at: Cell, minOf: MinOf): PlacedWidget[] | null {
  const me = list.find((p) => p.widget === widget);
  if (!me) return null;
  const others = list.filter((p) => p !== me);
  const target = inside({ ...boxOf(me), ...to });
  if (!others.some((o) => hit(target, o))) return put(list, widget, target);
  const under = others.find((o) => holds(o, at));
  if (under) return swap(list, me, under, minOf);
  const box = settle(target, others, at, minOf(widget));
  return box && put(list, widget, box);
}

/** One step with the arrow keys: into free space, or swapping places with the widget in the way. */
export function nudgeWidget(list: PlacedWidget[], widget: string, dx: number, dy: number, minOf: MinOf): PlacedWidget[] | null {
  const me = list.find((p) => p.widget === widget);
  if (!me) return null;
  const to = { ...boxOf(me), x: me.x + dx, y: me.y + dy };
  if (to.x < 0 || to.y < 0 || to.x + to.w > COLS || to.y + to.h > ROWS) return null;
  const blockers = list.filter((p) => p !== me && hit(to, p)).sort(readingOrder);
  if (blockers.length === 0) return put(list, widget, to);
  for (const b of blockers) {
    const swapped = swap(list, me, b, minOf);
    if (swapped) return swapped;
  }
  return null;
}

/**
 * Moves one edge of a widget to the grid line `line`. Widgets in the way give up room, down to their minimum size;
 * the edge stops where nobody can give any more.
 */
export function resizeWidget(list: PlacedWidget[], widget: string, side: Side, line: number, minOf: MinOf): PlacedWidget[] {
  const me = list.find((p) => p.widget === widget);
  if (!me) return list;
  const across = side === "left" || side === "right";
  // The same sums work for both directions: `at`/`len` along the edge's movement, `from`/`span` across it.
  const [at, len, from, span] = across ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
  const end = across ? COLS : ROWS;
  const min = minOf(widget)[len];
  const beside = list.filter((p) => p !== me && p[from] < me[from] + me[span] && me[from] < p[from] + p[span]);

  if (side === "right" || side === "bottom") {
    const after = beside.filter((p) => p[at] >= me[at] + me[len]);
    const limit = Math.min(end, ...after.map((p) => p[at] + p[len] - minOf(p.widget)[len]));
    const to = clamp(line, me[at] + min, Math.max(limit, me[at] + me[len]));
    return list.map((p) => {
      if (p === me) return { ...p, [len]: to - p[at] };
      return after.includes(p) && p[at] < to ? { ...p, [at]: to, [len]: p[at] + p[len] - to } : p;
    });
  }
  const before = beside.filter((p) => p[at] + p[len] <= me[at]);
  const limit = Math.max(0, ...before.map((p) => p[at] + minOf(p.widget)[len]));
  const to = clamp(line, Math.min(limit, me[at]), me[at] + me[len] - min);
  return list.map((p) => {
    if (p === me) return { ...p, [at]: to, [len]: p[at] + p[len] - to };
    return before.includes(p) && p[at] + p[len] > to ? { ...p, [len]: to - p[at] } : p;
  });
}

/** Makes room for a new widget along one side of another, which gives up at most half of itself. */
function split(list: PlacedWidget[], host: PlacedWidget, widget: string, size: Size, side: Side, minOf: MinOf): PlacedWidget[] | null {
  const across = side === "left" || side === "right";
  const [at, len, span] = across ? (["x", "w", "h"] as const) : (["y", "h", "w"] as const);
  const min = minOf(widget);
  const got = Math.max(min[len], Math.min(size[len], Math.floor(host[len] / 2)));
  if (host[span] < min[span] || host[len] - got < minOf(host.widget)[len]) return null;
  const first = side === "left" || side === "top";
  const mine = { ...boxOf(host), [at]: first ? host[at] : host[at] + host[len] - got, [len]: got };
  const theirs = { ...boxOf(host), [at]: first ? host[at] + got : host[at], [len]: host[len] - got };
  return [...put(list, host.widget, theirs), { widget, ...mine }];
}

/**
 * Drops a new widget with the pointer over the cell `at`. Over free space it goes there, trimmed if the space is
 * tight; over another widget it takes a part of it, on the side nearest the pointer.
 */
export function dropWidget(list: PlacedWidget[], widget: string, size: Size, at: Cell, minOf: MinOf): PlacedWidget[] | null {
  if (list.some((p) => p.widget === widget)) return null;
  const host = list.find((p) => holds(p, at));
  if (!host) {
    const box = settle({ x: at.x - Math.floor(size.w / 2), y: at.y - Math.floor(size.h / 2), ...size }, list, at, minOf(widget));
    return box && [...list, { widget, ...box }];
  }
  // How far the pointer is from each side, as a share of the widget, so a wide widget isn't always split left/right.
  const dx = (at.x + 0.5 - host.x) / host.w;
  const dy = (at.y + 0.5 - host.y) / host.h;
  const near: [Side, number][] = [["left", dx], ["right", 1 - dx], ["top", dy], ["bottom", 1 - dy]];
  for (const [side] of near.sort((a, b) => a[1] - b[1])) {
    const next = split(list, host, widget, size, side, minOf);
    if (next) return next;
  }
  return null;
}

/**
 * Adds a widget without a chosen place: the first free spot, at its usual size or the largest that fits. On a full
 * page the biggest widget that can spare the room is split. Null when every widget is as small as it can be.
 */
export function addWidget(list: PlacedWidget[], widget: string, size: Size, minOf: MinOf): PlacedWidget[] | null {
  if (list.some((p) => p.widget === widget)) return null;
  const min = minOf(widget);
  const sizes: Size[] = [];
  for (let w = size.w; w >= min.w; w--) for (let h = size.h; h >= min.h; h--) sizes.push({ w, h });
  for (const s of sizes.sort((a, b) => b.w * b.h - a.w * a.h)) {
    for (let y = 0; y + s.h <= ROWS; y++) {
      for (let x = 0; x + s.w <= COLS; x++) {
        const box = { x, y, ...s };
        if (!list.some((p) => hit(p, box))) return [...list, { widget, ...box }];
      }
    }
  }
  for (const host of [...list].sort((a, b) => b.w * b.h - a.w * a.h)) {
    const next = split(list, host, widget, size, "right", minOf) ?? split(list, host, widget, size, "bottom", minOf);
    if (next) return next;
  }
  return null;
}

export const removeWidget = (list: PlacedWidget[], widget: string): PlacedWidget[] => list.filter((p) => p.widget !== widget);
