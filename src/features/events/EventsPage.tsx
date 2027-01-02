"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { allEvents as everyEvent } from "@/core/classTimes";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { ClassMark } from "@/features/classes/bits";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { dayName, duration, hm, shortDate } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, CatMark, Panel, Tag, Toast } from "@/ui/parts";
import EventDetail from "./EventDetail";
import EventDialog from "./EventDialog";
import { EventMark } from "./bits";
import { allEvents, filterOptions, kindOf, lastDay, ruleText, upcoming, UPCOMING_DAYS, weekdayShort, withPlace, type ListedEvent, type Occurrence } from "./view";
import s from "./events.module.css";

const GUIDE: GuideStep[] = [
  { target: "events-days", title: "Coming up", body: `The next ${UPCOMING_DAYS} days, day by day. An event that repeats is on every day it happens; today's finished ones stay, dimmed, and cancelled ones are crossed out.` },
  { target: "events-all", title: "All events", body: "Each event once, with the day it happens next. The times of a class are together under its name. Show past adds the ones that are over." },
  { target: "events-filter", title: "Filter by category", body: "Pick one or more categories to show only their events. Classes shows the times of your classes, and None the events without a category." },
  { target: "events-days", title: "Details", body: "Click an event to see its rule, timebox setting and dates, and to edit or delete it. Mark a date as cancelled when it was or will be called off: that frees its time in the Timebox. Restore brings it back. Once a day has come, mark whether you were early, late or missed it, and press the mark again to clear it. Repeating events then show how often each happened. Lectures, labs and tutorials come from your classes, so those you change with Edit class." },
  { target: "events-new", title: "New event", body: "Exclusive events block the timebox; events that allow parallel work let sessions sit on top of them. Repeating events can stop on a date." },
];

/** The Events page: the coming days beside a list of every event, and the details panel. Fits the window; both lists scroll. */
export default function EventsPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const [filter, setFilter] = useState<string[]>([]);
  const [showPast, setShowPast] = useState(false);
  /** The open event, and the day it was opened from if there was one. */
  const [opened, setOpened] = useState<{ id: ID; date?: DateKey } | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error" }>();
  const say = useCallback((message: string, tone: "info" | "error" = "info") => setNotice({ message, tone }), []);
  const clearNotice = useCallback(() => setNotice(undefined), []);
  usePageGuide(GUIDE);
  // "/events?event=<id>" (from "Open in Events" on Home or the Timebox) opens that event's panel, with "&date=" on that day.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id = query.get("event");
    if (id) setOpened({ id, date: query.get("date") ?? undefined });
  }, []);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today, now } = clock;
  const nowMin = nowMinute(today, today, now) ?? 0;
  const events = everyEvent(snap);
  const days = upcoming(snap, today, nowMin, filter);
  const all = allEvents(snap, today, nowMin, filter);
  const selected = opened?.id ?? null;
  const event = events.find((e) => e.id === selected);
  const filtered = filter.length > 0;
  const toggleFilter = (id: string) => setFilter((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
  const nothing = events.length === 0;
  const inFilter = filtered ? " in these categories" : "";
  const groups = [
    { label: "Repeating", items: all.repeating },
    { label: "One-off", items: all.oneOff },
  ].filter((g) => g.items.length);
  const past = showPast ? all.past : [];
  const row = (x: ListedEvent) => <EventRow key={x.event.id} x={x} snap={snap} today={today} selected={x.event.id === selected} onOpen={() => setOpened({ id: x.event.id })} />;

  return (
    <div className={s.page}>
      <div className={s.toolbar}>
        <h1 className={s.pageTitle} data-surface="page">Events</h1>
        <div className={s.filters} role="group" aria-label="Filter by category" data-guide="events-filter">
          {filterOptions(snap).map((c) => (
            <button key={c.id} type="button" className={s.chip} aria-pressed={filter.includes(c.id)} onClick={() => toggleFilter(c.id)}>
              {c.color && <CatMark color={colorVar(c.color)} />}{c.name}
            </button>
          ))}
          {filtered && <button type="button" className={s.clear} data-surface="page" onClick={() => setFilter([])}>Clear</button>}
        </div>
        <span data-guide="events-new"><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New event</Button></span>
      </div>

      <div className={s.cols}>
        <Panel title="Coming up" id="events-days-h" count={`Next ${UPCOMING_DAYS} days`} decor guide="events-days">
          <div className={s.list} data-scroll="drag">
            {days.length === 0 && <p className={s.empty}>{nothing ? "No events yet. Add meetings, shifts or anything else with a fixed time." : `Nothing in the next ${UPCOMING_DAYS} days${inFilter}.`}</p>}
            {days.map((d) => (
              <section key={d.date} className={s.day} aria-label={dayName(d.date, today)}>
                <div className={`${s.date} ${d.date === today ? s.today : ""}`}>
                  <span>{d.date === today ? "Today" : weekdayShort(d.date)}</span>
                  <b>{shortDate(d.date)}</b>
                </div>
                <div className={s.items}>
                  {d.items.map((o) => <DayRow key={o.event.id} o={o} snap={snap} today={today} selected={o.event.id === selected && (!opened?.date || opened.date === o.date)} onOpen={() => setOpened({ id: o.event.id, date: o.date })} />)}
                </div>
              </section>
            ))}
          </div>
        </Panel>

        <Panel title="All events" id="events-all-h" guide="events-all"
          actions={all.past.length > 0 && <button type="button" className={s.chip} aria-pressed={showPast} onClick={() => setShowPast((v) => !v)}>Show past ({all.past.length})</button>}>
          <div className={s.list} data-scroll="drag">
            {!groups.length && !all.classes.length && !past.length && <p className={s.empty}>{nothing ? "Each event you add is listed here once." : `No current events${inFilter}.`}</p>}
            {groups.map((g) => <Group key={g.label} label={g.label} count={g.items.length}>{g.items.map(row)}</Group>)}
            {all.classes.length > 0 && (
              <Group label="Classes" count={all.classes.length}>
                {all.classes.map((c) => (
                  <div key={c.id} className={s.class}>
                    <div className={s.className}><ClassMark color={c.color} /><span>{c.name}</span></div>
                    {c.times.map((x) => <ClassTime key={x.event.id} x={x} className={c.name} today={today} selected={x.event.id === selected} onOpen={() => setOpened({ id: x.event.id })} />)}
                  </div>
                ))}
              </Group>
            )}
            {past.length > 0 && <Group label="Past" count={past.length}>{past.map(row)}</Group>}
          </div>
        </Panel>
      </div>

      {event && <EventDetail key={`${event.id}@${opened?.date}`} event={event} date={opened?.date} snap={snap} today={today} nowMinute={nowMin} onClose={() => setOpened(null)} onNotice={say} />}
      <EventDialog open={adding} snap={snap} today={today} onClose={() => setAdding(false)} onSaved={(m) => say(m)} />
      {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
    </div>
  );
}

function Group({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <section className={s.group} aria-label={label}>
      <div className={s.groupHead}>
        <span className={s.groupChip}>{label}</span>
        <span className={s.rule} aria-hidden="true" />
        <span className={s.code}>{count}</span>
      </div>
      {children}
    </section>
  );
}

/** An event on one day of Coming up: its time, name and location, and whether it's on now, over, or the next to start. */
function DayRow({ o, snap, today, selected, onOpen }: { o: Occurrence; snap: Snapshot; today: DateKey; selected: boolean; onOpen: () => void }) {
  const e = o.event;
  const status = o.cancelled ? "Cancelled" : o.ended ? "Ended" : o.now ? "Now" : o.startsIn !== undefined ? `In ${duration(o.startsIn)}` : "";
  return (
    <button type="button" className={`${s.row} ${s.dayRow} ${o.ended || o.cancelled ? s.ended : ""} ${o.cancelled ? s.off : ""} ${o.now && !o.cancelled ? s.now : ""} ${selected ? s.sel : ""}`} onClick={onOpen}
      aria-label={`${e.title}, ${dayName(o.date, today)} ${hm(e.startMinute)} to ${hm(e.endMinute)}${e.place ? `, ${e.place}` : ""}${status ? `, ${status.toLowerCase()}` : ""}. Open details.`}>
      <span className={s.tm}>{hm(e.startMinute)}–{hm(e.endMinute)}</span>
      <span className={s.tt}><EventMark event={e} snap={snap} /><span>{e.title}</span></span>
      <span className={s.meta}>{e.place}</span>
      <span className={s.status}>{o.now && !o.cancelled ? <Tag>Now</Tag> : status}</span>
    </button>
  );
}

/** When a listed event happens next, or when it was. */
const whenOf = (x: ListedEvent, today: DateKey) => (x.next ? dayName(x.next, today) : x.endedToday ? "Ended today" : x.cancelled ? "Cancelled" : shortDate(lastDay(x.event)));

/** An event in All events: its name and rule, and the day it happens next (or last did). */
function EventRow({ x, snap, today, selected, onOpen }: { x: ListedEvent; snap: Snapshot; today: DateKey; selected: boolean; onOpen: () => void }) {
  const e = x.event;
  const time = `${hm(e.startMinute)}–${hm(e.endMinute)}`;
  const when = whenOf(x, today);
  return (
    <button type="button" className={`${s.row} ${s.listRow} ${x.next ? "" : s.ended} ${x.cancelled ? s.off : ""} ${selected ? s.sel : ""}`} onClick={onOpen} aria-label={`${e.title}, ${ruleText(e)}, ${time}, ${x.next ? `next ${when}` : when}. Open details.`}>
      <span className={s.ti}>
        <span className={s.tt}><EventMark event={e} snap={snap} /><span>{e.title}</span></span>
        <span className={s.meta}>{e.recurrence === "never" ? withPlace(time, e) : `${ruleText(e)} · ${time}`}</span>
      </span>
      <span className={s.when}>{when}</span>
    </button>
  );
}

/** One lecture, lab or tutorial under its class. */
function ClassTime({ x, className, today, selected, onOpen }: { x: ListedEvent; className: string; today: DateKey; selected: boolean; onOpen: () => void }) {
  const e = x.event;
  const time = `${hm(e.startMinute)}–${hm(e.endMinute)}`;
  const when = whenOf(x, today);
  return (
    <button type="button" className={`${s.time} ${x.next ? "" : s.ended} ${x.cancelled ? s.off : ""} ${selected ? s.sel : ""}`} onClick={onOpen} aria-label={`${e.title}, ${ruleText(e)}, ${time}, ${x.next ? `next ${when}` : when}. Open details.`}>
      <span>{kindOf(e, className)}</span>
      <span className={s.meta}>{weekdayShort(e.date)} {time}</span>
      <span className={s.when}>{when}</span>
    </button>
  );
}
