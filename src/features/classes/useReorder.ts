"use client";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { moveTo } from "./view";

/**
 * Putting the lines of a form in another order: drag a line by its handle, or press the up and down arrows on it.
 * The lines trade places while dragging, and Esc puts them back. Nothing is saved here; that's up to the form.
 */
export function useReorder<T extends { key: string }>(items: T[], onChange: (items: T[]) => void, nameOf: (item: T) => string) {
  /** The element whose lines are marked data-line. */
  const list = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  /** The latest move in words, for screen readers. */
  const [said, setSaid] = useState("");
  // Drag handlers live outside React's render, so they read the latest lines through a ref.
  const latest = useRef({ items, onChange });
  latest.current = { items, onChange };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const lines = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-line]") ?? [])];
  const move = (key: string, to: number) => {
    const now = latest.current.items;
    const from = now.findIndex((x) => x.key === key);
    if (from < 0 || to < 0 || to >= now.length || to === from) return;
    latest.current.onChange(moveTo(now, from, to));
    setSaid(`${nameOf(now[from])}: ${to + 1} of ${now.length}.`);
  };
  // A long list scrolls along with the line being moved.
  const order = items.map((x) => x.key).join();
  const moving = useRef<string | null>(null);
  useEffect(() => {
    const i = latest.current.items.findIndex((x) => x.key === moving.current);
    if (i >= 0) lines()[i]?.scrollIntoView({ block: "nearest" });
  }, [order]);

  const start = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    if (e.button !== 0 || !e.isPrimary) return;
    stop.current?.();
    const before = latest.current.items;
    moving.current = key;
    setHeld(key);
    document.documentElement.classList.add("dragging");

    const onMove = (ev: PointerEvent) => {
      // The line the pointer is level with. Past either end, that's the first or the last.
      const boxes = lines().map((el) => el.getBoundingClientRect());
      const below = boxes.findIndex((box) => ev.clientY < box.bottom);
      const to = below < 0 ? boxes.length - 1 : below;
      const from = latest.current.items.findIndex((x) => x.key === key);
      // Next to a taller line, wait until the pointer will still be on this one after they trade places. Otherwise they'd flicker.
      const size = boxes[from]?.height ?? 0;
      const early = to > from ? ev.clientY < boxes[to].bottom - size : to < from && ev.clientY > boxes[to].top + size;
      move(key, early ? to - Math.sign(to - from) : to);
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKeyDown, true);
      document.documentElement.classList.remove("dragging");
      stop.current = null;
      moving.current = null;
      setHeld(null);
    };
    const cancel = () => {
      finish();
      latest.current.onChange(before);
      setSaid("Move cancelled.");
    };
    const onKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      // Only the drag ends; the window around the form stays open.
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKeyDown, true);
    stop.current = finish;
  };

  const onKey = (e: KeyboardEvent<HTMLElement>, key: string) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step || held) return;
    e.preventDefault();
    moving.current = key;
    move(key, items.findIndex((x) => x.key === key) + step);
  };

  return { list, held, said, start, onKey };
}
