"use client";
import { useState } from "react";
import { CATEGORIES } from "@/config/categories";
import type { CalendarEvent } from "@/domain/types";
import { toDateKey } from "@/lib/dates";
import { groupByCategory, listEvents, NO_CATEGORY, type EventFilters, type EventSort, type ListedEvent } from "@/lib/eventList";
import { useAppData } from "./AppDataProvider";
import EventCard from "./EventCard";
import EventDialog from "./EventDialog";
import { useNow } from "./useNow";
import styles from "./pages.module.css";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function EventList() {
  const now = useNow();
  return now ? <Board now={now} /> : <p role="status">Loading…</p>;
}

function Board({ now }: { now: Date }) {
  const app = useAppData();
  const [sort, setSort] = useState<EventSort>("date");
  const [filters, setFilters] = useState<EventFilters>({ category: "all", recurrence: "all", showPast: false });
  const [grouped, setGrouped] = useState(false);
  const [editing, setEditing] = useState<{ event: CalendarEvent | null } | null>(null);
  if (app.status === "loading") return <p role="status">Loading…</p>;

  const today = toDateKey(now);
  const listed = listEvents(app.events.items, today, filters, sort);
  const filtered = filters.category !== "all" || filters.recurrence !== "all";
  const renderList = (items: ListedEvent[]) => (
    <ul className={styles.eventGrid}>
      {items.map(({ event, next }) => <EventCard key={event.id} event={event} next={next} today={today} onEdit={() => setEditing({ event })} />)}
    </ul>
  );

  return (
    <>
      {app.status === "error" && (
        <p role="alert" className={styles.error}>
          Changes could not be saved on this device. Aoi is running from memory, so anything you change will be lost when you close this tab.
        </p>
      )}
      <div className={styles.toolbar}>
        <h1>Events</h1>
        <button onClick={() => setEditing({ event: null })}>New event</button>
      </div>

      <div className={styles.controls} role="group" aria-label="Sort and filter events">
        <label>
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as EventSort)}>
            <option value="date">Date</option>
            <option value="time">Start time</option>
            <option value="title">Title</option>
          </select>
        </label>
        <label>
          Category
          <select value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}>
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={NO_CATEGORY}>No category</option>
          </select>
        </label>
        <label>
          Repeats
          <select value={filters.recurrence} onChange={(e) => setFilters((f) => ({ ...f, recurrence: e.target.value as EventFilters["recurrence"] }))}>
            <option value="all">Any</option>
            <option value="never">Never</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={filters.showPast} onChange={(e) => setFilters((f) => ({ ...f, showPast: e.target.checked }))} />
          Show past events
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
          Group by category
        </label>
      </div>

      <p role="status" className={styles.muted}>{plural(listed.length, "event")}</p>

      {listed.length === 0 ? (
        filtered || filters.showPast ? (
          <p>
            No events match these filters.{" "}
            <button onClick={() => setFilters({ category: "all", recurrence: "all", showPast: false })}>Clear filters</button>
          </p>
        ) : (
          <p>No upcoming events. Create one with New event.</p>
        )
      ) : grouped ? (
        groupByCategory(listed, CATEGORIES).map((g) => (
          <section key={g.id} className={styles.group} aria-labelledby={`evg-${g.id}`}>
            <h2 id={`evg-${g.id}`}>{g.name} <span className={styles.count}>({plural(g.items.length, "event")})</span></h2>
            {renderList(g.items)}
          </section>
        ))
      ) : (
        renderList(listed)
      )}

      <EventDialog
        open={editing !== null}
        event={editing?.event ?? null}
        entries={app.timebox.items}
        today={today}
        onClose={() => setEditing(null)}
        onSave={(e) => void app.events.save(e)}
      />
    </>
  );
}
