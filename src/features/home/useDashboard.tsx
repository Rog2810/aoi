"use client";
import { useCallback, useState, type ReactNode } from "react";
import type { DateKey, ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import EventDetail from "@/features/events/EventDetail";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskToggle } from "@/features/tasks/useTaskToggle";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { Toast } from "@/ui/parts";

/** What every widget gets: the data, and what is selected or hovered on the page, so widgets react to each other. */
export interface WidgetProps {
  snap: Snapshot;
  today: DateKey;
  now: Date;
  /** The task and the event whose side panel is open (one at a time). */
  selected: ID | null;
  selectedEvent: ID | null;
  /** The task to light up across widgets: the hovered one, or else the open one. */
  active: ID | null;
  onOpen: (taskId: ID) => void;
  onOpenEvent: (eventId: ID) => void;
  onHover: (taskId: ID | null) => void;
  onToggle: (task: Task) => void;
  onError: (message: string) => void;
}

/**
 * Everything a page of widgets shares: what is selected and hovered, and the side panels, dialogs and notices the
 * widgets open. Used by Home and Layouts, so a widget works the same on both. `props` is null while loading;
 * render `overlays` after the widgets.
 *
 * Hovering a task redraws the page on every row the mouse passes. The callbacks here stay the same between redraws,
 * so widgets wrapped in memo() that don't use `active` are left alone.
 */
export function useDashboard(): { props: WidgetProps | null; overlays: ReactNode } {
  const snap = useSnapshot();
  const clock = useClock();
  const [selected, setSelected] = useState<ID | null>(null);
  const [hover, setHover] = useState<ID | null>(null);
  // One side panel at a time: opening an event closes the task panel and the other way round.
  const [selectedEvent, setSelectedEvent] = useState<ID | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error" }>();
  const clearNotice = useCallback(() => setNotice(undefined), []);
  const [error, setError] = useState<string>();
  const clearError = useCallback(() => setError(undefined), []);
  const { toggle, dialog } = useTaskToggle(snap, clock?.today, setError);
  const onOpen = useCallback((id: ID) => { setSelectedEvent(null); setSelected(id); }, []);
  const onOpenEvent = useCallback((id: ID) => { setSelected(null); setSelectedEvent(id); }, []);
  const onToggle = useCallback((t: Task) => void toggle(t), [toggle]);

  if (!snap || !clock) return { props: null, overlays: null };
  const { today, now } = clock;
  const task = snap.tasks.find((t) => t.id === selected);
  const event = snap.events.find((e) => e.id === selectedEvent);

  return {
    props: {
      snap, today, now, selected, selectedEvent,
      active: hover ?? (task && !task.closed ? task.id : null),
      onOpen,
      onOpenEvent,
      onHover: setHover,
      onToggle,
      onError: setError,
    },
    overlays: (
      <>
        {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setSelected(null)} onOpen={setSelected} onToggle={onToggle} />}
        {event && <EventDetail key={event.id} event={event} snap={snap} today={today} nowMinute={nowMinute(today, today, now) ?? 0} onClose={() => setSelectedEvent(null)} onNotice={(message, tone = "info") => setNotice({ message, tone })} />}
        {dialog}
        {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
        {error && <Toast message={error} tone="error" onDone={clearError} />}
      </>
    ),
  };
}
