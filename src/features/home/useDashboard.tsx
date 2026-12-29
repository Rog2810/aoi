"use client";
import { useCallback, useState, type ReactNode } from "react";
import { allEvents } from "@/core/classTimes";
import type { DateKey, ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import AssignmentDetail from "@/features/classes/AssignmentDetail";
import { findAssignment } from "@/features/classes/view";
import EventDetail from "@/features/events/EventDetail";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskActions } from "@/features/tasks/useTaskActions";
import { placeSession } from "@/features/timebox/place";
import ScheduleDialog, { type ScheduleTarget } from "@/features/timebox/ScheduleDialog";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { useToast } from "@/ui/parts";

/** What every widget gets: the data, and what is selected or hovered on the page, so widgets react to each other. */
export interface WidgetProps {
  snap: Snapshot;
  today: DateKey;
  now: Date;
  /** The task, event or assignment whose side panel is open (one at a time). */
  selected: ID | null;
  selectedEvent: ID | null;
  selectedAssignment: ID | null;
  /** The task to light up across widgets: the hovered one, or else the open one. */
  active: ID | null;
  onOpen: (taskId: ID) => void;
  onOpenEvent: (eventId: ID) => void;
  onOpenAssignment: (assignmentId: ID) => void;
  /** Opens the Schedule form for a waiting session, or for a project's next one. */
  onSchedule: (what: ScheduleTarget["what"], title: string) => void;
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
  const dispatch = useDispatch();
  // One side panel at a time: opening one closes the others.
  const [open, setOpen] = useState<{ kind: "task" | "event" | "assignment"; id: ID } | null>(null);
  const [hover, setHover] = useState<ID | null>(null);
  const [placing, setPlacing] = useState<Omit<ScheduleTarget, "date"> | null>(null);
  const { say, toast } = useToast();
  const onError = useCallback((message: string) => say(message, "error"), [say]);
  const actions = useTaskActions(snap, clock?.today, say);
  const onOpen = useCallback((id: ID) => setOpen({ kind: "task", id }), []);
  const onOpenEvent = useCallback((id: ID) => setOpen({ kind: "event", id }), []);
  const onOpenAssignment = useCallback((id: ID) => setOpen({ kind: "assignment", id }), []);
  const onSchedule = useCallback<WidgetProps["onSchedule"]>((what, title) => setPlacing({ what, title }), []);
  const close = () => setOpen(null);

  if (!snap || !clock) return { props: null, overlays: null };
  const { today, now } = clock;
  const idOf = (kind: "task" | "event" | "assignment") => (open?.kind === kind ? open.id : null);
  const selected = idOf("task");
  const selectedEvent = idOf("event");
  const selectedAssignment = idOf("assignment");
  const task = snap.tasks.find((t) => t.id === selected);
  const event = allEvents(snap).find((e) => e.id === selectedEvent);
  const assignment = selectedAssignment ? findAssignment(snap, selectedAssignment) : undefined;

  return {
    props: {
      snap, today, now, selected, selectedEvent, selectedAssignment,
      active: hover ?? (task && !task.closed ? task.id : null),
      onOpen,
      onOpenEvent,
      onOpenAssignment,
      onSchedule,
      onHover: setHover,
      onToggle: actions.toggle,
      onError,
    },
    overlays: (
      <>
        {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={close} onOpen={onOpen} actions={actions} onNotice={say} />}
        {event && <EventDetail key={event.id} event={event} snap={snap} today={today} nowMinute={nowMinute(today, today, now) ?? 0} onClose={close} onNotice={say} />}
        {assignment && <AssignmentDetail key={assignment.assignment.id} listed={assignment} snap={snap} today={today} onClose={close} onOpenTask={onOpen} say={say} />}
        <ScheduleDialog
          target={placing && { ...placing, date: today }}
          ctx={{ snap, now, newId: () => "" }}
          today={today}
          onClose={() => setPlacing(null)}
          onPlace={async (t, date, d) => {
            const placed = await placeSession(dispatch, t.what, date, d, today);
            if (!placed.ok) return placed.message;
            say(placed.message);
            return null;
          }}
        />
        {actions.dialog}
        {toast}
      </>
    ),
  };
}
