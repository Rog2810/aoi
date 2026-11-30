"use client";
import { useEffect, useState, type FormEvent } from "react";
import { CATEGORIES } from "@/config/categories";
import { TAGS } from "@/config/tags";
import type { CalendarEvent, TimeboxEntry } from "@/domain/types";
import { formatDueDate } from "@/lib/dates";
import { buildEvent, emptyEventInput, eventConflicts, inputFromEvent, validateEvent, type EventInput } from "@/lib/eventForm";
import { MAX_CATEGORIES, MAX_TAGS } from "@/lib/tasks";
import Modal from "./Modal";
import styles from "./pages.module.css";

interface Props {
  open: boolean;
  event: CalendarEvent | null; // null = a new event
  entries: TimeboxEntry[];
  today: string;
  onClose: () => void;
  onSave: (event: CalendarEvent) => void;
}

export default function EventDialog({ open, event, entries, today, onClose, onSave }: Props) {
  const [form, setForm] = useState<EventInput>(() => emptyEventInput(today));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setForm(event ? inputFromEvent(event) : emptyEventInput(today));
    setErrors({});
  }, [open, event, today]);

  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k: "categoryIds" | "tagIds", id: string) =>
    setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateEvent(form);
    if (Object.keys(found).length === 0) {
      const built = buildEvent(form, new Date(), event ?? undefined);
      const clash = eventConflicts(built, entries, today);
      if (clash.length === 0) {
        onSave(built);
        onClose();
        return;
      }
      found.overlap = `This overlaps ${clash.length} scheduled session${clash.length === 1 ? "" : "s"}, the first on ${formatDueDate(clash[0].date)}. Unschedule ${clash.length === 1 ? "it" : "them"} first, or choose "Allows parallel work".`;
    }
    setErrors(found);
  };

  const err = (k: string) => errors[k] && <div id={`ev-err-${k}`} className={styles.err} role="alert">⚠ {errors[k]}</div>;
  const bad = (k: string) => ({ "aria-invalid": Boolean(errors[k]), "aria-describedby": errors[k] ? `ev-err-${k}` : undefined });

  const [y, m, d] = form.date.split("-").map(Number);
  const hint =
    !y || form.recurrence === "never" ? null
    : form.recurrence === "daily" ? "Repeats every day."
    : form.recurrence === "weekly" ? `Repeats every ${new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(new Date(y, m - 1, d))}.`
    : d > 28 ? `Repeats on day ${d} of each month, and is skipped in months without that day.`
    : `Repeats on day ${d} of each month.`;

  return (
    <Modal open={open} title={event ? "Edit event" : "New event"} onClose={onClose}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <label>Title<input value={form.title} onChange={(e) => set("title", e.target.value)} {...bad("title")} /></label>{err("title")}
        <label>Description (optional)<textarea rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} /></label>
        <label>Date<input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} {...bad("date")} /></label>{err("date")}
        <div className={styles.twoCol}>
          <label>Start time<input type="time" step={300} value={form.start} onChange={(e) => set("start", e.target.value)} {...bad("start")} /></label>
          <label>End time<input type="time" step={300} value={form.end} onChange={(e) => set("end", e.target.value)} {...bad("end")} /></label>
        </div>
        {err("start")}{err("end")}
        <label>
          Repeats
          <select value={form.recurrence} onChange={(e) => set("recurrence", e.target.value as EventInput["recurrence"])}>
            <option value="never">Never</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        {hint && <p className={styles.muted}>{hint}</p>}
        <fieldset>
          <legend>While this event is on</legend>
          <label className={styles.radio}>
            <input type="radio" name="overlap" checked={form.overlapPolicy === "exclusive"} onChange={() => set("overlapPolicy", "exclusive")} />
            Exclusive: no sessions can be placed during it
          </label>
          <label className={styles.radio}>
            <input type="radio" name="overlap" checked={form.overlapPolicy === "allows-parallel-work"} onChange={() => set("overlapPolicy", "allows-parallel-work")} />
            Allows parallel work: sessions may overlap it
          </label>
        </fieldset>
        {err("overlap")}
        <fieldset>
          <legend>Categories (up to {MAX_CATEGORIES})</legend>
          {CATEGORIES.map((c) => <label key={c.id}><input type="checkbox" checked={form.categoryIds.includes(c.id)} onChange={() => toggle("categoryIds", c.id)} />{c.name}</label>)}
        </fieldset>
        {err("categories")}
        <fieldset>
          <legend>Tags (up to {MAX_TAGS})</legend>
          {TAGS.map((t) => <label key={t.id}><input type="checkbox" checked={form.tagIds.includes(t.id)} onChange={() => toggle("tagIds", t.id)} />{t.name}</label>)}
        </fieldset>
        {err("tags")}
        <div className={styles.row}>
          <button type="submit">{event ? "Save changes" : "Create event"}</button>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
