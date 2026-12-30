import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import type { DateKey } from "@/core/model";
import { moveDay } from "./view";

/**
 * Moves between the days of a grid with the keyboard (see moveDay). The grid's days carry `data-date`.
 * After a key press, focus follows the chosen day, once the grid has caught up and draws it (`ready`).
 */
export function useDayKeys(grid: RefObject<HTMLElement | null>, selected: DateKey, ready: boolean, onMove: (to: DateKey) => void) {
  const followFocus = useRef(false);
  useEffect(() => {
    if (!followFocus.current || !ready) return;
    followFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${selected}"]`)?.focus();
  }, [grid, selected, ready]);

  return (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Start from the focused day: after changing month with the buttons, the chosen day may be out of sight.
    const to = moveDay((e.target as HTMLElement).dataset.date ?? selected, e.key);
    if (!to) return;
    e.preventDefault();
    followFocus.current = true;
    onMove(to);
  };
}
