import type { Layout, PlacedWidget } from "@/core/model";

/** A starting point for a new layout. `name` is suggested as the layout's name; the user can change everything. */
export interface Starter { id: string; name: string; about: string; widgets: PlacedWidget[] }

export const STARTERS: Starter[] = [
  {
    id: "focus", name: "Focus", about: "Only the session timer, large.",
    widgets: [{ widget: "session", x: 6, y: 3, w: 12, h: 10 }],
  },
  {
    id: "end-of-day", name: "End of day", about: "Everything at once, with today in front.",
    widgets: [
      { widget: "timebox", x: 0, y: 0, w: 6, h: 16 },
      { widget: "agenda", x: 6, y: 0, w: 6, h: 16 },
      { widget: "calendar", x: 12, y: 0, w: 12, h: 9 },
      { widget: "session", x: 12, y: 9, w: 6, h: 7 },
      { widget: "reminders", x: 18, y: 9, w: 6, h: 7 },
    ],
  },
  {
    id: "study", name: "Study", about: "Your classes, and the week to plan.",
    widgets: [
      { widget: "grades", x: 0, y: 0, w: 9, h: 9 },
      { widget: "graded-work", x: 9, y: 0, w: 7, h: 9 },
      { widget: "to-schedule", x: 16, y: 0, w: 8, h: 9 },
      { widget: "week-ahead", x: 0, y: 9, w: 14, h: 7 },
      { widget: "projects", x: 14, y: 9, w: 10, h: 7 },
    ],
  },
  {
    id: "look-back", name: "Look back", about: "What you did today and this week.",
    widgets: [
      { widget: "done-today", x: 0, y: 0, w: 9, h: 16 },
      { widget: "category-time", x: 9, y: 0, w: 8, h: 9 },
      { widget: "quick-add", x: 17, y: 0, w: 7, h: 9 },
      { widget: "reminders", x: 9, y: 9, w: 15, h: 7 },
    ],
  },
  {
    id: "home", name: "My home", about: "The same arrangement as Home.",
    widgets: [
      { widget: "calendar", x: 0, y: 0, w: 12, h: 10 },
      { widget: "session", x: 0, y: 10, w: 6, h: 6 },
      { widget: "reminders", x: 6, y: 10, w: 6, h: 6 },
      { widget: "agenda", x: 12, y: 0, w: 6, h: 16 },
      { widget: "timebox", x: 18, y: 0, w: 6, h: 16 },
    ],
  },
  { id: "blank", name: "New layout", about: "An empty page to fill yourself.", widgets: [] },
];

/** "Focus", or "Focus 2" when there is already a Focus. */
export function freeName(name: string, layouts: Pick<Layout, "name">[]): string {
  const taken = new Set(layouts.map((l) => l.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`.toLowerCase())) n++;
  return `${name} ${n}`;
}
