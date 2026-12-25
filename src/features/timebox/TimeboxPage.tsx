"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Ctx } from "@/core/command";
import { dayWindow, resizeSession, scheduleProjectSession, scheduleSession, SNAP_MINUTES, unscheduleSession } from "@/core/commands/schedule";
import { restoreProject } from "@/core/commands/projects";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { isDateKey } from "@/lib/dates";
import { useDeleteSession } from "@/features/tasks/useDeleteSession";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { dayName, duration, hm } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, useToast } from "@/ui/parts";
import Backlog, { type BacklogTab } from "./Backlog";
import DayColumn, { PX } from "./DayColumn";
import ScheduleDialog, { type ScheduleTarget } from "./ScheduleDialog";
import NewSessionDialog from "./NewSessionDialog";
import ProjectDialog from "./ProjectDialog";
import { useDraft } from "./useDraft";
import { misfitRows, nowMinute, planDrop, range, sessionsInDay, type Drop, type Dragged, type SessionBlock } from "./view";
import s from "./timebox.module.css";

/** The ⓘ guide. Each `target` matches a `data-guide` or a panel's `guide` prop. */
const STEPS: GuideStep[] = [
  { target: "timebox-backlog", title: "Backlog", body: "Unscheduled holds the sessions that still need a time. Drag one onto the day, or press its calendar button to type a time instead." },
  { target: "timebox-tabs", title: "Three lists", body: "Scheduled lists what you've placed from today on: click a session to go to it. Projects shows your ongoing work and this week's time on each. Drag from there to plan an hour for one." },
  { target: "timebox-day", title: "The day", body: "Drag a session to move it, or its bottom edge to change its length. Drag it back to the Backlog to unschedule it. If a gap is too short, Aoi can place part of a session and keep the rest for later. Hatched events let you work alongside them." },
  { target: "timebox-bar", title: "Change the day", body: "The arrows go a day back or forward. Beside them are the sessions on this day, the time you've planned and the time still free." },
];
const GUIDE: GuideStep[] = [
  ...STEPS,
  { target: "timebox-draft", title: "Start a draft", body: "Try out a different plan, over as many days as you like. Your real plan stays as it is until you keep the draft, and you can discard it at any time." },
];
/** The guide while a draft is open: its last stop is the draft bar, which takes the place of the button. */
const DRAFT_GUIDE: GuideStep[] = [
  ...STEPS,
  { target: "timebox-draft", title: "Your draft", body: "You're changing a copy of your plan. Dashed sessions are the ones you changed. Keep draft makes it your real plan, and Discard leaves your real plan as it was." },
];

interface DragState { what: Dragged; label: string; grab: number; x0: number; y0: number; moved: boolean }

export default function TimeboxPage() {
  const snap = useSnapshot();
  const clock = useClock();
  return snap && clock ? <Board snap={snap} now={clock.now} today={clock.today} /> : <p role="status">Loading…</p>;
}

/** `real` is the data as it is. While a draft is open, `snap` is the drafted plan and `change` changes only that. */
function Board({ snap: real, now, today }: { snap: Snapshot; now: Date; today: DateKey }) {
  const dispatch = useDispatch();
  const { say, toast } = useToast();
  const { plan, change, start, bar, dialogs } = useDraft(real, now, today, say);
  const snap = plan?.snap ?? real;
  usePageGuide(plan ? DRAFT_GUIDE : GUIDE);
  const [day, setDay] = useState<DateKey>(today);
  // "/timebox?day=<date>" (from "Open in Timebox" on the Calendar) opens that day.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const d = query.get("day");
    if (d && isDateKey(d)) setDay(d);
    // "/timebox?tab=projects" comes from the Tasks page, after creating a project.
    if (query.get("tab") === "projects") setTab("projects");
  }, []);
  const [tab, setTab] = useState<BacklogTab>("unscheduled");
  const [selected, setSelected] = useState<ID | null>(null);
  const [target, setTarget] = useState<ScheduleTarget | null>(null);
  const { remove: removeSession, dialog: sessionDialog } = useDeleteSession(snap, say, change);
  const [drop, setDropState] = useState<Drop | null>(null);
  const dropRef = useRef<Drop | null>(null); // the same value, readable when the pointer is released
  const setDrop = (d: Drop | null) => {
    dropRef.current = d;
    setDropState(d);
  };
  const [pointer, setPointer] = useState<{ x: number; y: number; label: string } | null>(null);
  const [dragId, setDragId] = useState<ID | null>(null);
  const [newFor, setNewFor] = useState<ID | "" | null>(null);
  // The project being edited, if any.
  const [projectFor, setProjectFor] = useState<ID | null>(null);
  const [overBacklog, setOverBacklogState] = useState(false);
  const overBacklogRef = useRef(false);
  const setOverBacklog = (v: boolean) => {
    overBacklogRef.current = v;
    setOverBacklogState(v);
  };
  const backlogRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);

  // Drag handlers live outside React's render, so they read the latest data through refs.
  const live = useRef({ snap, now, day, today });
  live.current = { snap, now, day, today };
  const ctx = (): Ctx => ({ snap: live.current.snap, now: live.current.now, newId: () => "" });
  const win = dayWindow(snap.settings.dayEndMinute);

  /** Scrolls the day so `minute` sits near the top. */
  const scrollTo = useCallback((minute: number) => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = Math.max(0, (minute - dayWindow(live.current.snap.settings.dayEndMinute).from) * PX - 60);
  }, []);
  useEffect(() => {
    scrollTo(nowMinute(day, today, new Date()) ?? 8 * 60);
  }, [day]); // only when the day changes

  /* ---------------- placing ---------------- */

  const placeDrop = async (what: Dragged, date: DateKey, d: Extract<Drop, { ok: true }>): Promise<string | null> => {
    const minutes = d.end - d.start;
    const r =
      what.kind === "resize"
        ? await change(resizeSession, { sessionId: what.sessionId, startMinute: d.start, endMinute: d.end })
        : what.kind === "project"
          ? await change(scheduleProjectSession, { projectId: what.projectId, date, startMinute: d.start, minutes })
          : await change(scheduleSession, { sessionId: what.sessionId, date, startMinute: d.start, minutes: d.part ? minutes : undefined });
    if (!r.ok) return r.error;
    const when = `${dayName(date, live.current.today)} ${range(d.start, d.end)}`;
    say(
      what.kind === "resize"
        ? `Now ${duration(minutes)} long. The task's estimate follows.`
        : d.part
          ? `Placed ${duration(minutes)} at ${when}. The other ${duration(d.total - minutes)} stays unscheduled.`
          : `Placed at ${when}.`,
    );
    return null;
  };

  /* ---------------- dragging ---------------- */

  const minuteAt = (clientY: number) => {
    const r = colRef.current!.getBoundingClientRect();
    return dayWindow(live.current.snap.settings.dayEndMinute).from + (clientY - r.top) / PX;
  };
  const snapTo = (m: number) => Math.round(m / SNAP_MINUTES) * SNAP_MINUTES;

  const onMove = useCallback((e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
    d.moved = true;
    const sc = scrollerRef.current!;
    const r = sc.getBoundingClientRect();
    // Scroll the day while dragging near its top or bottom edge.
    if (e.clientY < r.top + 40) sc.scrollTop -= 14;
    else if (e.clientY > r.bottom - 40) sc.scrollTop += 14;
    const inside = (rect: DOMRect) => e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    const over = inside(r);
    const { day: dday } = live.current;
    if (d.what.kind === "resize") setDrop(planDrop(ctx(), dday, d.what, snapTo(minuteAt(e.clientY))));
    else {
      // A block dragged from the timebox onto the backlog will be unscheduled on release.
      const toBacklog = d.what.kind === "session" && Boolean(d.what.placed) && Boolean(backlogRef.current && inside(backlogRef.current.getBoundingClientRect()));
      setOverBacklog(toBacklog);
      setDrop(over && !toBacklog ? planDrop(ctx(), dday, d.what, snapTo(minuteAt(e.clientY) - d.grab)) : null);
      setPointer({ x: e.clientX, y: e.clientY, label: toBacklog ? `${d.label} · unschedule` : d.label });
    }
  }, []); // reads everything through refs

  const onUp = useCallback(() => {
    window.removeEventListener("pointermove", onMove);
    const d = drag.current;
    const current = dropRef.current;
    const toBacklog = overBacklogRef.current;
    drag.current = null;
    setPointer(null);
    setDragId(null);
    setDrop(null);
    setOverBacklog(false);
    if (!d) return;
    if (d.moved && toBacklog && d.what.kind === "session") {
      const b = sessionsInDay(live.current.snap, live.current.day, live.current.today).find((x) => x.sessionId === (d.what as { sessionId: ID }).sessionId);
      if (b) void unschedule(b);
      return;
    }
    if (!d.moved) {
      // A press without moving on a block opens (or closes) its options.
      const what = d.what;
      if (what.kind === "session") setSelected((sel) => (sel === what.sessionId ? null : what.sessionId));
      return;
    }
    if (!current) return;
    if (!current.ok) return say(current.problem, "error");
    void placeDrop(d.what, live.current.day, current).then((problem) => problem && say(problem, "error"));
  }, [onMove]); // placeDrop and say only use stable setters and refs

  useEffect(() => () => window.removeEventListener("pointermove", onMove), [onMove]);

  const startDrag = useCallback((e: ReactPointerEvent<HTMLElement>, what: Dragged, label: string, grab = 0) => {
    if (e.button !== 0) return;
    // Presses on a button inside the row (its Schedule button) are clicks, not drags.
    const btn = (e.target as Element).closest("button");
    if (btn && btn !== e.currentTarget && e.currentTarget.contains(btn)) return;
    e.preventDefault();
    drag.current = { what, label, grab, x0: e.clientX, y0: e.clientY, moved: false };
    setDragId(what.kind === "project" ? null : what.sessionId);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  }, [onMove, onUp]);

  /* ---------------- block options ---------------- */

  const unschedule = async (b: SessionBlock) => {
    const r = await change(unscheduleSession, { sessionId: b.sessionId });
    setSelected(null);
    if (!r.ok) return say(r.error, "error");
    say(b.owner.type === "project" ? `Removed ${b.owner.title} · S${b.number}. Project sessions only exist while scheduled.` : `${b.owner.title} · S${b.number} is back in Unscheduled.`);
  };

  /* ---------------- from the backlog (kept the same between redraws, see Backlog) ---------------- */

  const restore = useCallback(async (id: ID) => {
    const r = await dispatch(restoreProject, { id });
    say(r.ok ? "Project restored." : r.error, r.ok ? "info" : "error");
  }, [dispatch, say]);
  const show = useCallback((date: DateKey, sessionId: ID, start: number) => {
    setDay(date);
    setSelected(sessionId);
    requestAnimationFrame(() => scrollTo(start));
  }, [scrollTo]);
  const misfits = useMemo(() => plan ? new Map(misfitRows(plan, today).map((r) => [r.id, r.when])) : undefined, [plan, today]);
  const planDay = day < today ? today : day;
  const schedule = useCallback((what: Dragged, title: string) => setTarget({ what: what as ScheduleTarget["what"], title, date: planDay }), [planDay]);

  return (
    <>
      <div className={`${s.page} ${plan ? s.drafting : ""}`}>
        <div className={s.toolbar} data-surface="page">
          <h1 className={s.pageTitle}>Timebox</h1>
          {!plan && (
            <>
              <span className={s.hint}>Drag a session onto the day. Drag a block to move it, or its bottom edge to change its length. Days run {hm(win.from)} to {hm(win.to)}.</span>
              <span data-guide="timebox-draft"><Button icon="edit" title="Rework your plan without changing the real one" onClick={start}>Start a draft</Button></span>
            </>
          )}
        </div>
        {bar}

        <div className={s.layout}>
          <div ref={backlogRef} style={{ minHeight: 0 }}>
            <Backlog
              snap={snap}
              today={today}
              tab={tab}
              onTab={setTab}
              draggingId={dragId}
              onDragStart={startDrag}
              onSchedule={schedule}
              onShow={show}
              onNewSession={setNewFor}
              onDeleteSession={removeSession}
              onEditProject={setProjectFor}
              onRestoreProject={restore}
              unscheduleHint={overBacklog}
              misfits={misfits}
            />
          </div>
          <DayColumn
            snap={snap}
            day={day}
            today={today}
            now={now}
            onDay={(d) => {
              setSelected(null);
              setDay(d);
            }}
            scrollerRef={scrollerRef}
            colRef={colRef}
            selected={selected}
            onSelect={setSelected}
            liftedId={drop && dragId ? dragId : null}
            drop={drop}
            onDragStart={startDrag}
            onUnschedule={(b) => void unschedule(b)}
            changed={plan?.changed ?? null}
          />
        </div>
      </div>

      {pointer && (
        <div className={s.drag} style={{ left: pointer.x, top: pointer.y }} aria-hidden="true">
          <span className={s.grip} style={{ backgroundImage: "radial-gradient(currentColor 1.4px, transparent 1.6px)" }} />
          {pointer.label}
        </div>
      )}

      <ScheduleDialog
        target={target}
        ctx={{ snap, now, newId: () => "" }}
        today={today}
        onClose={() => setTarget(null)}
        onPlace={(t, date, d) => {
          setDay(date);
          return placeDrop(t.what, date, d);
        }}
      />

      <ProjectDialog
        open={projectFor !== null}
        project={real.projects.find((p) => p.id === projectFor)}
        snap={real}
        onClose={() => setProjectFor(null)}
        onSaved={(message) => say(message)}
      />

      <NewSessionDialog
        taskId={newFor}
        snap={snap}
        change={change}
        onClose={() => setNewFor(null)}
        onAdded={(message) => {
          setTab("unscheduled");
          say(message);
        }}
      />

      {sessionDialog}
      {dialogs}
      {toast}
    </>
  );
}
