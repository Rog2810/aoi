"use client";
import { useCallback, useEffect, useState } from "react";
import { allEvents as everyEvent, type ShownEvent } from "@/core/classTimes";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { dayName, hm, plural, shortDate } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, CatMark, Panel, Tabs, Tag, Toast } from "@/ui/parts";
import EventDetail from "./EventDetail";
import EventDialog from "./EventDialog";
import { EventMark } from "./bits";
import { allEvents, eventLabel, filterOptions, isCurrent, lastDay, ruleText, upcoming, UPCOMING_DAYS, withPlace, type ListedEvent } from "./view";
import s from "./events.module.css";

type TabId = "upcoming" | "all";

const GUIDE: GuideStep[] = [
  { target: "events-tabs", title: "Upcoming or all", body: `Upcoming lists every event in the next ${UPCOMING_DAYS} days by day; today's finished ones stay, dimmed, and cancelled ones are crossed out. All events lists each event once: repeating, then one-off, and past ones with Show past.` },
  { target: "events-filter", title: "Filter by category", body: "Pick one or more categories to show only their events. Classes shows the times of your classes, and None the events without a category." },
  { target: "events-list", title: "Details", body: "Click an event to see its rule, timebox setting and dates, and to edit or delete it. Mark a date as cancelled when it was or will be called off: that frees its time in the Timebox. Restore brings it back. Once a day has come, mark whether you were early, late or missed it, and press the mark again to clear it. Repeating events then show how often each happened. Lectures, labs and tutorials come from your classes, so those you change with Edit class." },
  { target: "events-new", title: "New event", body: "Exclusive events block the timebox; events that allow parallel work let sessions sit on top of them. Repeating events can stop on a date." },
];

/** The Events page: what's coming up, every event, and the details panel. Fits the window; the list scrolls. */
export default function EventsPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const [tab, setTab] = useState<TabId>("upcoming");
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
  const up = upcoming(snap, today, nowMin, filter);
  const all = allEvents(snap, today, nowMin, filter);
  const selected = opened?.id ?? null;
  const event = events.find((e) => e.id === selected);
  const current = events.filter((e) => isCurrent(e, today)).length;
  const allCount = all.repeating.length + all.oneOff.length + (showPast ? all.past.length : 0);
  const filtered = filter.length > 0;
  const toggleFilter = (id: string) => setFilter((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));

  const groups = [
    { label: "Repeating", items: all.repeating },
    { label: "One-off", items: all.oneOff },
    ...(showPast ? [{ label: "Past", items: all.past }] : []),
  ].filter((g) => g.items.length);

  return (
    <div className={s.page}>
      <div className={s.toolbar} data-surface="page">
        <h1 className={s.pageTitle}>Events</h1>
        <span className={s.count}>{current} upcoming · {events.length} in all</span>
        <span className={s.grow} />
        <span data-guide="events-new"><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New event</Button></span>
      </div>

      <Panel title={tab === "upcoming" ? `Next ${UPCOMING_DAYS} days` : "All events"} id="events-h" decor className={`${s.panel} ${event ? s.withPanel : ""}`}>
        <div className={s.bar}>
          <div className={s.tabs} data-guide="events-tabs">
            <Tabs<TabId> idBase="events" label="Upcoming or all events" value={tab} onChange={setTab}
              tabs={[{ id: "upcoming", label: "Upcoming", count: up.count }, { id: "all", label: "All events", count: allCount }]} />
          </div>
          <span className={s.sep} aria-hidden="true" />
          <div className={s.filters} role="group" aria-label="Filter by category" data-guide="events-filter">
            <span className={s.fl} aria-hidden="true">Category</span>
            {filterOptions(snap).map((c) => (
              <button key={c.id} type="button" className={s.chip} aria-pressed={filter.includes(c.id)} onClick={() => toggleFilter(c.id)}>
                {c.color && <CatMark color={colorVar(c.color)} />}{c.name}
              </button>
            ))}
            {filtered && <button type="button" className={s.clear} onClick={() => setFilter([])}>Clear</button>}
          </div>
          {tab === "all" && (
            <>
              <span className={s.sep} aria-hidden="true" />
              <button type="button" className={s.chip} aria-pressed={showPast} onClick={() => setShowPast((v) => !v)}>Show past{all.past.length ? ` (${all.past.length})` : ""}</button>
            </>
          )}
        </div>

        <div id="events-panel" role="tabpanel" aria-labelledby={`events-tab-${tab}`} className={s.list} data-scroll="drag" data-guide="events-list">
          {tab === "upcoming" ? (
            up.days.length === 0 ? (
              <p className={s.empty}>{events.length === 0 ? "No events yet. Add meetings, shifts or anything else with a fixed time." : `Nothing in the next ${UPCOMING_DAYS} days${filtered ? " in these categories" : ""}.`}</p>
            ) : (
              up.days.map((d) => (
                <section key={d.date} className={s.day} aria-label={dayName(d.date, today)}>
                  <div className={s.dayHead}>
                    <span className={`${s.dayChip} ${d.date === today ? s.dayToday : ""}`}>{dayName(d.date, today)}</span>
                    <span className={s.rule} aria-hidden="true" />
                    <span className={s.code}>{plural(d.items.filter((o) => !o.cancelled).length, "event")}</span>
                  </div>
                  {d.items.map((o) => (
                    <button key={`${o.event.id}@${o.date}`} type="button" className={`${s.row} ${o.ended || o.cancelled ? s.ended : ""} ${o.cancelled ? s.off : ""} ${o.event.id === selected && (!opened?.date || opened.date === o.date) ? s.sel : ""}`} onClick={() => setOpened({ id: o.event.id, date: o.date })}
                      aria-label={`${o.event.title}, ${dayName(o.date, today)} ${hm(o.event.startMinute)} to ${hm(o.event.endMinute)}${o.event.place ? `, ${o.event.place}` : ""}${o.cancelled ? ", cancelled" : o.ended ? ", ended" : o.now ? ", happening now" : ""}. Open details.`}>
                      <span className={s.tm}>{hm(o.event.startMinute)}–{hm(o.event.endMinute)}</span>
                      <TitleCell event={o.event} snap={snap} sub={withPlace(ruleText(o.event), o.event)} />
                      <span className={s.meta}>{eventLabel(o.event, snap)}</span>
                      <PolicyTag event={o.event} />
                      <span>{o.cancelled ? <span className={s.endTag}>Cancelled</span> : o.ended ? <span className={s.endTag}>Ended</span> : o.now ? <Tag>Now</Tag> : null}</span>
                    </button>
                  ))}
                </section>
              ))
            )
          ) : groups.length === 0 ? (
            <p className={s.empty}>{events.length === 0 ? "No events yet." : `No ${showPast ? "" : "current "}events${filtered ? " in these categories" : ""}.`}</p>
          ) : (
            groups.map((g) => (
              <section key={g.label} className={s.day} aria-label={g.label}>
                <div className={s.dayHead}>
                  <span className={s.dayChip}>{g.label}</span>
                  <span className={s.rule} aria-hidden="true" />
                  <span className={s.code}>{plural(g.items.length, "event")}</span>
                </div>
                {g.items.map((x) => <AllRow key={x.event.id} x={x} snap={snap} today={today} selected={x.event.id === selected} onOpen={() => setOpened({ id: x.event.id })} />)}
              </section>
            ))
          )}
        </div>
      </Panel>

      {event && <EventDetail key={`${event.id}@${opened?.date}`} event={event} date={opened?.date} snap={snap} today={today} nowMinute={nowMin} onClose={() => setOpened(null)} onNotice={say} />}
      <EventDialog open={adding} snap={snap} today={today} onClose={() => setAdding(false)} onSaved={(m) => say(m)} />
      {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
    </div>
  );
}

function TitleCell({ event, snap, sub }: { event: ShownEvent; snap: Snapshot; sub: string }) {
  return (
    <span className={s.ti}>
      <span className={s.tt}><EventMark event={event} snap={snap} />{event.title}</span>
      <span className={s.meta}>{sub}</span>
    </span>
  );
}

const PolicyTag = ({ event }: { event: ShownEvent }) => (
  <span>{event.overlapPolicy === "exclusive" ? <Tag>Exclusive</Tag> : <Tag soft>Parallel work</Tag>}</span>
);

/** A row in All events: the rule and time, then when it next happens (or when it was). */
function AllRow({ x, snap, today, selected, onOpen }: { x: ListedEvent; snap: Snapshot; today: string; selected: boolean; onOpen: () => void }) {
  const e = x.event;
  const [label, value] = x.next ? ["Next", dayName(x.next, today)] : x.endedToday ? ["Ended", "Today"] : x.cancelled ? ["Cancelled", dayName(x.cancelled, today)] : ["Was on", shortDate(lastDay(e))];
  return (
    <button type="button" className={`${s.row} ${s.all} ${x.next ? "" : s.ended} ${x.cancelled ? s.off : ""} ${selected ? s.sel : ""}`} onClick={onOpen} aria-label={`${e.title}, ${ruleText(e)}${e.place ? `, ${e.place}` : ""}, ${label} ${value}. Open details.`}>
      <TitleCell event={e} snap={snap} sub={withPlace(`${ruleText(e)} · ${hm(e.startMinute)}–${hm(e.endMinute)}`, e)} />
      <span className={s.nx}><span className={s.fl}>{label}</span><b>{value}</b></span>
      <span className={s.meta}>{eventLabel(e, snap)}</span>
      <PolicyTag event={e} />
    </button>
  );
}
