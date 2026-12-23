"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { arrangeLayout } from "@/core/commands/layouts";
import { addWidget, COLS, dropWidget, moveWidget, nudgeWidget, removeWidget, resizeWidget, ROWS, type Side } from "@/core/layout";
import type { Layout, PlacedWidget } from "@/core/model";
import { minSizeOf, widgetById } from "@/features/home/widgets";
import { useDispatch } from "@/store/react";

/** A drag in progress. `next` is how the page would look if it ended now; null means it can't go there. */
export interface Drag {
  kind: "move" | "resize" | "new";
  widget: string;
  /** How far the pointer has moved, and where it is in the window. */
  dx: number;
  dy: number;
  x: number;
  y: number;
  /** The pointer is over the page. */
  over: boolean;
  next: PlacedWidget[] | null;
}

const UNDO_STEPS = 50;
const nameOf = (id: string) => widgetById(id)?.name ?? "Widget";
const between = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
/** Widgets this version of Aoi knows. A layout may still list one that has since been removed. */
const known = (layout: Layout) => layout.widgets.filter((p) => widgetById(p.widget));

/**
 * Arranging a layout: dragging, resizing, adding, removing and undoing. Every finished change is saved at once, so
 * leaving the page never loses work; Undo steps back through the changes since editing began.
 */
export function useArrange(layout: Layout, editing: boolean, onError: (message: string) => void) {
  const dispatch = useDispatch();
  const canvas = useRef<HTMLDivElement>(null);
  // While editing, the page is drawn from this copy, so a drop shows straight away instead of after the save.
  const [draft, setDraft] = useState(() => known(layout));
  const [past, setPast] = useState<PlacedWidget[][]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** The latest change in words, for screen readers. */
  const [said, setSaid] = useState("");
  const list = editing ? draft : known(layout);
  // Drag handlers live outside React's render, so they read the latest list through a ref.
  const latest = useRef(list);
  latest.current = list;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const begin = () => {
    setDraft(known(layout));
    setPast([]);
    setSaid("");
  };

  const save = async (next: PlacedWidget[], before: PlacedWidget[]) => {
    setDraft(next);
    const r = await dispatch(arrangeLayout, { id: layout.id, widgets: next });
    if (r.ok) return;
    setDraft(before);
    onError(r.error);
  };
  const commit = (next: PlacedWidget[], words: string) => {
    const before = latest.current;
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    setPast((p) => [...p.slice(1 - UNDO_STEPS), before]);
    setSaid(words);
    void save(next, before);
  };
  const undo = () => {
    const before = past[past.length - 1];
    if (!before) return;
    setPast(past.slice(0, -1));
    setSaid("Change undone.");
    void save(before, latest.current);
  };

  const whereabouts = (next: PlacedWidget[], id: string) => {
    const p = next.find((x) => x.widget === id);
    return p ? `${nameOf(id)}: column ${p.x + 1}, row ${p.y + 1}, ${p.w} wide, ${p.h} tall.` : "";
  };

  const add = (id: string) => {
    const w = widgetById(id);
    const next = w && addWidget(latest.current, id, w.size, minSizeOf);
    if (!next) return onError(`There's no room for ${nameOf(id)}. Remove a widget first.`);
    commit(next, `Added. ${whereabouts(next, id)}`);
  };
  const remove = (id: string) => commit(removeWidget(latest.current, id), `${nameOf(id)} removed.`);

  /** Starts a drag: moving a widget, pulling its edges (`sides`), or bringing a new one from the catalogue. */
  const start = (e: ReactPointerEvent<HTMLElement>, kind: Drag["kind"], widget: string, sides: Side[] = []) => {
    if (e.button !== 0 || !e.isPrimary) return;
    // Presses on a button inside a catalogue card (Add) are clicks, not drags.
    const button = (e.target as Element).closest("button");
    if (button && button !== e.currentTarget) return;
    stop.current?.();
    const base = latest.current;
    const me = base.find((p) => p.widget === widget);
    const size = widgetById(widget)?.size;
    if (kind === "new" ? me || !size : !me) return;
    const from = { x: e.clientX, y: e.clientY };
    let now: Drag | null = null;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      if (!canvas.current || (!now && Math.hypot(dx, dy) < 4)) return;
      if (!now && kind !== "resize") document.documentElement.classList.add("dragging");
      const r = canvas.current.getBoundingClientRect();
      const [cw, ch] = [r.width / COLS, r.height / ROWS];
      const over = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      const at = { x: between(Math.floor((ev.clientX - r.left) / cw), 0, COLS - 1), y: between(Math.floor((ev.clientY - r.top) / ch), 0, ROWS - 1) };
      const [cx, cy] = [Math.round(dx / cw), Math.round(dy / ch)];
      let next: PlacedWidget[] | null = null;
      if (kind === "new") next = over && size ? dropWidget(base, widget, size, at, minSizeOf) : null;
      else if (me && kind === "move") next = moveWidget(base, widget, { x: me.x + cx, y: me.y + cy }, at, minSizeOf);
      else if (me) {
        // Always from where the drag began, so pulling an edge back gives the neighbours their room back.
        const line = { left: me.x + cx, right: me.x + me.w + cx, top: me.y + cy, bottom: me.y + me.h + cy };
        next = sides.reduce((l, side) => resizeWidget(l, widget, side, line[side], minSizeOf), base);
      }
      now = { kind, widget, dx, dy, x: ev.clientX, y: ev.clientY, over, next };
      setDrag(now);
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", onKey, true);
      document.documentElement.classList.remove("dragging");
      stop.current = null;
      setDrag(null);
    };
    const onUp = () => {
      const d = now;
      finish();
      if (!d) return;
      if (d.next) commit(d.next, whereabouts(d.next, widget));
      else if (d.over) onError(`${nameOf(widget)} doesn't fit there. Try a larger space.`);
    };
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      finish();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", onKey, true);
    stop.current = finish;
  };

  /** Arrow keys move a widget, Shift + arrows change its size, Delete removes it. */
  const onKey = (e: KeyboardEvent<HTMLElement>, id: string) => {
    const now = latest.current;
    const me = now.find((p) => p.widget === id);
    if (!me) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      canvas.current?.focus();
      return remove(id);
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [dx, dy] = step;
    const next = e.shiftKey
      ? dx ? resizeWidget(now, id, "right", me.x + me.w + dx, minSizeOf) : resizeWidget(now, id, "bottom", me.y + me.h + dy, minSizeOf)
      : nudgeWidget(now, id, dx, dy, minSizeOf);
    if (next) commit(next, whereabouts(next, id));
    else setSaid(`${nameOf(id)} can't move that way.`);
  };

  return { canvas: useCallback((el: HTMLDivElement | null) => { canvas.current = el; }, []), list, drag, said, begin, add, remove, start, onKey, undo, canUndo: past.length > 0 };
}
