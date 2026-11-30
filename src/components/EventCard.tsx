"use client";
import { CATEGORIES } from "@/config/categories";
import { TAGS } from "@/config/tags";
import type { CalendarEvent } from "@/domain/types";
import { daysBetween, formatDueDate, formatMinute } from "@/lib/dates";
import MarqueeText from "./MarqueeText";
import styles from "./pages.module.css";

const REPEAT = { never: "Does not repeat", daily: "Repeats daily", weekly: "Repeats weekly", monthly: "Repeats monthly" } as const;

interface Props { event: CalendarEvent; next: string | null; today: string; onEdit: () => void }

export default function EventCard({ event, next, today, onEdit }: Props) {
  const shown = next ?? event.date;
  const gap = daysBetween(today, shown);
  const when = next === null ? "past" : gap === 0 ? "today" : `in ${gap} day${gap === 1 ? "" : "s"}`;
  const cats = CATEGORIES.filter((c) => event.categoryIds.includes(c.id));
  const tags = TAGS.filter((t) => event.tagIds.includes(t.id));

  return (
    <li className={styles.card} data-marquee-host>
      <MarqueeText className={styles.cardTitle}>{event.title}</MarqueeText>
      <div>{event.recurrence !== "never" && next ? "Next: " : ""}{formatDueDate(shown)} ({when})</div>
      <div>{formatMinute(event.startMinute)}–{formatMinute(event.endMinute)}</div>
      <div className={styles.muted}>{REPEAT[event.recurrence]} · {event.overlapPolicy === "exclusive" ? "Exclusive" : "Allows parallel work"}</div>
      {event.description && <div className={styles.muted}>{event.description}</div>}
      {(cats.length > 0 || tags.length > 0) && (
        <div className={styles.chips}>
          {cats.map((c) => <span key={c.id} className={styles.chip}><span className={styles.swatch} style={{ background: c.color }} aria-hidden="true" />{c.name}</span>)}
          {tags.map((t) => <span key={t.id} className={styles.chip}>#{t.name}</span>)}
        </div>
      )}
      <div className={styles.actions}>
        <button onClick={onEdit} aria-label={`Edit ${event.title}`}>Edit</button>
      </div>
    </li>
  );
}
