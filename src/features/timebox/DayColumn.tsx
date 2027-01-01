"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { allEvents } from "@/core/classTimes";
import { dayWindow } from "@/core/commands/schedule";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { addDays } from "@/lib/dates";
import { dayName, duration, hm } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { LEAVING, useExit } from "@/ui/useExit";
import { classUrl } from "@/features/classes/view";
import { ruleText } from "@/features/events/view";
import { daySummary, eventsInDay, nowMinute, range, sessionsInDay, type Drop, type Dragged, type EventBlock, type SessionBlock } from "./view";
import s from "./timebox.module.css";

/** Pixels per minute on the column: one hour = 72 px. */
export const PX = 1.2;
/** Blocks this long or shorter show title and time on one line. */
const COMPACT_UP_TO = 25;

interface Props {
  snap: Snapshot;
  day: DateKey;
  today: DateKey;
  now: Date;
  onDay: (day: DateKey) => void;
  scrollerRef: RefObject<HTMLDivElement | null>;
  colRef: RefObject<HTMLDivElement | null>;
  selected: ID | null;
  onSelect: (id: ID | null) => void;
  /** The session being moved or resized (drawn faded), and the outline of where it would land. */
  liftedId: ID | null;
  drop: Drop | null;
  onDragStart: (e: ReactPointerEvent<HTMLElement>, what: Dragged, label: string, grab?: number) => void;
  onUnschedule: (b: SessionBlock) => void;
  /** While drafting: the sessions the draft changes, drawn dashed. Null when this is the real plan. */
  changed: ReadonlySet<ID> | null;
}

const STATE_WORDS = { done: "finished", started: "started", scheduled: "scheduled", missed: "missed", waiting: "waiting", dropped: "dropped" } as const;

/** One day, from the day-end time to the next morning, as a single tall column. */
export default function DayColumn({ snap, day, today, now, onDay, scrollerRef, colRef, selected, onSelect, liftedId, drop, onDragStart, onUnschedule, changed }: Props) {
  const router = useRouter();
  const win = dayWindow(snap.settings.dayEndMinute);
  const y = (m: number) => (m - win.from) * PX;
  const events = eventsInDay(snap, day);
  const sessions = sessionsInDay(snap, day, today);
  const sum = daySummary(snap, day, today, now);
  const nowM = nowMinute(day, today, now);
  const chosen = sessions.find((b) => b.sessionId === selected);
  // Keep the last chosen block so its options box can fade out after it closes.
  const lastSel = useRef(chosen);
  if (chosen) lastSel.current = chosen;
  const shown = useExit(Boolean(chosen));
  const sel = chosen ?? (shown.mounted ? lastSel.current : undefined);
  const popRef = useRef<HTMLDivElement>(null);

  // An event's info box works like a session's options box: one at a time, closes on an outside press, fades out.
  const [eventKey, setEventKey] = useState<string | null>(null);
  const chosenEvent = events.find((e) => e.id === eventKey);
  const lastEvent = useRef<EventBlock | undefined>(chosenEvent);
  if (chosenEvent) lastEvent.current = chosenEvent;
  const eventShown = useExit(Boolean(chosenEvent));
  const evSel = chosenEvent ?? (eventShown.mounted ? lastEvent.current : undefined);
  const evRecord = evSel && allEvents(snap).find((x) => x.id === evSel.eventId);
  const evPopRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) setEventKey(null); // choosing a session closes the event box
  }, [selected]);
  useEffect(() => setEventKey(null), [day]);
  useEffect(() => {
    if (!eventKey) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (evPopRef.current?.contains(t) || t?.closest?.(`[data-event="${eventKey}"]`)) return;
      setEventKey(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [eventKey]);
  useEffect(() => {
    if (chosenEvent) evPopRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [chosenEvent?.id]); // focus when an event is chosen
  const [yy, mm, dd] = day.split("-").map(Number);
  const date = new Date(Date.UTC(yy, mm - 1, dd));

  // The options box closes on any press outside it (or on its block, which toggles it).
  useEffect(() => {
    if (!selected) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (popRef.current?.contains(t) || t?.closest?.(`[data-session="${selected}"]`)) return;
      onSelect(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [selected, onSelect]);
  useEffect(() => {
    if (chosen) popRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [chosen?.sessionId]); // focus when a block is chosen

  const lines = [];
  for (let m = win.from; m < win.to; m += 30) {
    const midnight = m === 24 * 60;
    lines.push(
      <div key={m} className={`${s.hr} ${m % 60 ? s.half : ""} ${midnight ? s.midnight : ""}`} style={{ top: y(m) }}>
        {m % 60 === 0 && <span className={s.hl}>{midnight ? "00:00 ▸" : hm(m)}</span>}
      </div>,
    );
  }

  const blockClass = (b: SessionBlock) =>
    [s.blk, s.session, b.end - b.start <= COMPACT_UP_TO && s.compact, b.movable && s.movable, changed?.has(b.sessionId) && s.changed, b.state === "started" && s.started, b.state === "done" && s.done, b.state === "missed" && s.missed, selected === b.sessionId && s.selected, liftedId === b.sessionId && s.lifted]
      .filter(Boolean)
      .join(" ");

  return (
    <Panel title={dayName(day, today)} id="day-h" className={changed ? s.draftDay : undefined} count={changed ? <span className={s.draftTag}>Draft</span> : undefined}>
      <div className={s.dayBar} data-guide="timebox-bar">
        <span className={s.dnum} aria-hidden="true">{dd}</span>
        <div className={s.dname}>
          <b>{new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" }).format(date)}</b>
          <span className={s.meta}>{new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" }).format(date)}</span>
        </div>
        <Button icon="left" aria-label="Previous day" onClick={() => onDay(addDays(day, -1))} />
        <Button icon="right" aria-label="Next day" onClick={() => onDay(addDays(day, 1))} />
        {day !== today && <Button onClick={() => onDay(today)}>Today</Button>}
        <div className={s.sum}>
          <span><b>{sum.sessions}</b><small>Sessions</small></span>
          <span><b>{duration(sum.planned)}</b><small>Planned</small></span>
          <span><b>{duration(sum.free)}</b><small>Free</small></span>
        </div>
      </div>

      <div className={s.scroller} data-guide="timebox-day" ref={scrollerRef} data-scroll="">
        <div className={s.col} ref={colRef} style={{ height: y(win.to) }} aria-label={`Timebox for ${dayName(day, today)}, ${hm(win.from)} to ${hm(win.to)} the next morning`}>
          {nowM !== null && nowM > win.from && <div className={s.past} style={{ height: y(Math.min(nowM, win.to)) }} aria-hidden="true" />}
          {lines}

          {events.map((e) => (
            <button
              key={e.id}
              type="button"
              data-event={e.id}
              className={`${s.blk} ${s.event} ${e.parallel ? s.parallel : ""} ${e.end - e.start <= COMPACT_UP_TO ? s.compact : ""} ${eventKey === e.id ? s.selected : ""}`}
              style={{ top: y(e.start), height: y(e.end) - y(e.start), left: 0, right: 0 }}
              aria-label={`${e.title}, event, ${range(e.start, e.end)}${e.parallel ? ", allows parallel work" : ""}. Details.`}
              onClick={() => {
                onSelect(null);
                setEventKey((k) => (k === e.id ? null : e.id));
              }}
            >
              <span className={s.bt}>{e.title}</span>
              <span className={s.bm}>{range(e.start, e.end)}{e.parallel ? " · parallel work OK" : ""}</span>
            </button>
          ))}

          {sessions.map((b) => (
            <button
              key={b.sessionId}
              type="button"
              data-session={b.sessionId}
              className={blockClass(b)}
              style={{ top: y(b.start), height: y(b.end) - y(b.start), left: b.beside ? "42%" : 0, right: 0 }}
              aria-label={`${b.owner.title}, session ${b.number}, ${range(b.start, b.end)}, ${STATE_WORDS[b.state]}${changed?.has(b.sessionId) ? ", changed in this draft" : ""}. Options.`}
              onPointerDown={(e) => {
                if (!b.movable) return;
                const grab = Math.round((e.clientY - e.currentTarget.getBoundingClientRect().top) / PX);
                onDragStart(e, { kind: "session", sessionId: b.sessionId, minutes: b.end - b.start, worked: b.worked, placed: true }, `${b.owner.title} · S${b.number}`, grab);
              }}
              onClick={(e) => {
                // Mouse presses are handled by the drag code (a press without moving selects); keyboard opens here.
                if (e.detail === 0 || !b.movable) onSelect(selected === b.sessionId ? null : b.sessionId);
              }}
            >
              <span className={s.bt}>{b.state === "done" ? "✓ " : ""}{b.owner.title} · S{b.number}</span>
              <span className={s.bm}>{range(b.start, b.end)} · {b.state === "started" ? `${b.worked} of ${b.planned} min` : duration(b.end - b.start)}</span>
              {b.movable && (
                <span
                  className={s.edge}
                  aria-hidden="true"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onDragStart(e, { kind: "resize", sessionId: b.sessionId, start: b.start, worked: b.worked }, "");
                  }}
                />
              )}
            </button>
          ))}

          {drop && (
            <div className={`${s.ghost} ${!drop.ok ? s.ghostBad : drop.part ? s.ghostPart : ""}`} style={{ top: y(drop.start), height: Math.max(12, y(drop.end) - y(drop.start)) }} aria-hidden="true">
              {range(drop.start, drop.end)}
              {" · "}
              {!drop.ok ? drop.problem : drop.part ? `Fits ${duration(drop.end - drop.start)} of ${duration(drop.total)}; the rest stays unscheduled` : duration(drop.end - drop.start)}
            </div>
          )}

          {nowM !== null && nowM >= win.from && nowM <= win.to && <div className={s.now} style={{ top: y(nowM) }} aria-hidden="true" />}

          {sel && (
            <div ref={popRef} className={`${s.pop} ${shown.leaving ? LEAVING : ""}`} style={{ top: y(sel.start) }} role="dialog" aria-label="Session options" onKeyDown={(e) => e.key === "Escape" && onSelect(null)}>
              <span className={s.popKind}>{STATE_WORDS[sel.state]} session</span>
              <span className={s.popTitle}>{sel.owner.title} · Session {sel.number}</span>
              <span className={s.meta}>{dayName(day, today)} {range(sel.start, sel.end)} · {duration(sel.end - sel.start)}</span>
              <div className={s.popActions}>
                {sel.movable && <Button size="small" onClick={() => onUnschedule(sel)}>Unschedule</Button>}
                {sel.owner.type === "task" && <Button size="small" onClick={() => router.push(`/tasks?task=${sel.owner.id}`)}>Open task</Button>}
              </div>
            </div>
          )}

          {evSel && (
            <div ref={evPopRef} className={`${s.pop} ${eventShown.leaving ? LEAVING : ""}`} style={{ top: y(evSel.start) }} role="dialog" aria-label="Event details" onKeyDown={(e) => e.key === "Escape" && setEventKey(null)}>
              <span className={s.popKind}>{evSel.parallel ? "Event · parallel work OK" : evRecord?.fromClass ? "Class" : "Exclusive event"}</span>
              <span className={s.popTitle}>{evSel.title}</span>
              <span className={s.meta}>{dayName(evSel.date, today)} {range(evSel.start, evSel.end)} · {duration(evSel.end - evSel.start)}</span>
              {evRecord?.place && <span className={s.meta}>{evRecord.place}</span>}
              {evRecord && <span className={s.meta}>{ruleText(evRecord)}</span>}
              <span className={s.meta}>{evSel.parallel ? "Sessions can be placed over it." : "Sessions can't be placed over it."}</span>
              <div className={s.popActions}>
                {evRecord?.fromClass
                  ? <Button size="small" icon="classes" onClick={() => router.push(classUrl(evRecord.fromClass!.id))}>Open in Classes</Button>
                  : <Button size="small" icon="events" onClick={() => router.push(`/events?event=${evSel.eventId}&date=${evSel.date}`)}>Open in Events</Button>}
              </div>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
