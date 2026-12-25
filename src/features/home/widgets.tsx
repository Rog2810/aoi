import type { ReactNode } from "react";
import type { Size } from "@/core/layout";
import { nowMinute } from "@/features/timebox/view";
import type { IconName } from "@/ui/icons";
import WeekWidget from "@/features/report/WeekWidget";
import Agenda from "./Agenda";
import MonthCalendar from "./MonthCalendar";
import Reminders from "./Reminders";
import SessionWidget from "./SessionWidget";
import TodayTimebox from "./TodayTimebox";
import type { WidgetProps } from "./useDashboard";

export interface Widget {
  /** Saved in layouts, so never change one that has shipped. */
  id: string;
  name: string;
  /** One line for the catalogue on the Layouts page. */
  about: string;
  icon: IconName;
  /** Its size when first added to a layout, and the smallest it still works at. In cells of the layout grid (core/layout.ts). */
  size: Size;
  min: Size;
  render: (p: WidgetProps) => ReactNode;
}

/**
 * Every widget, in the order the catalogue lists them. To add one: write a component that draws a <Panel>, then add
 * an entry here. It shows up in the catalogue by itself. Home only shows the ones in HOME_WIDGETS.
 */
export const WIDGETS: Widget[] = [
  {
    id: "calendar", name: "Calendar", icon: "calendar", about: "The month, with busy days shaded and due dates marked.",
    size: { w: 12, h: 9 }, min: { w: 6, h: 7 },
    render: (p) => <MonthCalendar snap={p.snap} today={p.today} active={p.active} onHover={p.onHover} />,
  },
  {
    id: "agenda", name: "Agenda", icon: "tasks", about: "Open tasks by due date, and the week's events.",
    size: { w: 6, h: 10 }, min: { w: 5, h: 6 },
    render: (p) => (
      <Agenda snap={p.snap} today={p.today} nowMinute={nowMinute(p.today, p.today, p.now) ?? 0} selected={p.selected} onOpen={p.onOpen}
        selectedEvent={p.selectedEvent} onOpenEvent={p.onOpenEvent} onToggle={p.onToggle} onHover={p.onHover} onError={p.onError} />
    ),
  },
  {
    id: "timebox", name: "Timebox", icon: "timebox", about: "Today's events and planned sessions, hour by hour.",
    size: { w: 6, h: 14 }, min: { w: 5, h: 8 },
    render: (p) => <TodayTimebox snap={p.snap} today={p.today} now={p.now} onOpen={p.onOpen} onOpenEvent={p.onOpenEvent} />,
  },
  {
    id: "session", name: "Session", icon: "play", about: "The timer for what you're working on. Larger sizes get a larger clock.",
    size: { w: 8, h: 7 }, min: { w: 6, h: 6 },
    render: () => <SessionWidget />,
  },
  {
    id: "reminders", name: "Reminders", icon: "bell", about: "Things that come round again, and the days since you did them.",
    size: { w: 8, h: 6 }, min: { w: 5, h: 4 },
    render: (p) => <Reminders snap={p.snap} today={p.today} onError={p.onError} />,
  },
  {
    id: "week", name: "Week", icon: "report", about: "The time you worked each day this week, session by session.",
    size: { w: 10, h: 8 }, min: { w: 8, h: 7 },
    render: (p) => <WeekWidget snap={p.snap} today={p.today} />,
  },
];

export const widgetById = (id: string): Widget | undefined => WIDGETS.find((w) => w.id === id);
export const minSizeOf = (id: string): Size => widgetById(id)?.min ?? { w: 1, h: 1 };

/** What Home shows. Where each one goes is set in home.module.css. The order is the reading and Tab order. */
export const HOME_WIDGETS = ["calendar", "agenda", "timebox", "session", "reminders"];
