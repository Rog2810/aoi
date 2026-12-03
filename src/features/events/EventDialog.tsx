"use client";
import { useState, type FormEvent } from "react";
import type { Command } from "@/core/command";
import { saveEvent } from "@/core/commands/events";
import { createCategory, createTag, type NewLabel } from "@/core/commands/labels";
import { LIMITS } from "@/core/commands/tasks";
import type { CalendarEvent, DateKey, Recurrence } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { hm, longDate } from "@/ui/format";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, MultiSelect, TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";
import { ruleBase } from "./view";
import s from "./events.module.css";

const REPEATS: { value: Recurrence; label: string }[] = [
  { value: "never", label: "Once" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
const POLICIES: { value: CalendarEvent["overlapPolicy"]; label: string; help: string }[] = [
  { value: "exclusive", label: "Exclusive", help: "Blocks the timebox: no session can be placed over it (a lecture, an exam)." },
  { value: "allows-parallel-work", label: "Allows parallel work", help: "Sessions can be placed over it (a study group where you get work done)." },
];

interface Form {
  title: string;
  date: DateKey;
  start: string;
  end: string;
  recurrence: Recurrence;
  repeatUntil: DateKey | "";
  overlapPolicy: CalendarEvent["overlapPolicy"];
  categoryIds: string[];
  tagIds: string[];
  notes: string;
}

/** The form for an event. Categories and tags that no longer exist are dropped, so saving an older event doesn't fail on them. */
const formOf = (e: CalendarEvent | undefined, today: DateKey, snap: Snapshot): Form =>
  e
    ? {
        title: e.title, date: e.date, start: hm(e.startMinute), end: hm(e.endMinute), recurrence: e.recurrence, repeatUntil: e.repeatUntil ?? "", overlapPolicy: e.overlapPolicy,
        categoryIds: e.categoryIds.filter((id) => snap.categories.some((c) => c.id === id)), tagIds: e.tagIds.filter((id) => snap.tags.some((t) => t.id === id)), notes: e.notes ?? "",
      }
    : { title: "", date: today, start: "09:00", end: "10:00", recurrence: "never", repeatUntil: "", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], notes: "" };

/** "17:30" (or anything parseTimeText understands) to minutes; NaN when it isn't a time, so the command explains. */
function minutesOf(text: string): number {
  const t = parseTimeText(text);
  if (t === null) return NaN;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

interface Props { open: boolean; event?: CalendarEvent; snap: Snapshot; today: DateKey; onClose: () => void; onSaved: (message: string) => void }

/** New event, or (with `event`) edit one. The form is rebuilt each time it opens. */
export default function EventDialog(props: Props) {
  return (
    <Dialog open={props.open} title={props.event ? "Edit event" : "New event"} onClose={props.onClose}>
      {props.open && <EventForm {...props} />}
    </Dialog>
  );
}

/**
 * Checks happen in the saveEvent command; each message shows under the field it's about.
 * The end-date picker sits on the Repeats line and is always there (greyed out for Once), so nothing moves.
 */
function EventForm({ event, snap, today, onClose, onSaved }: Props) {
  const dispatch = useDispatch();
  const [form, setForm] = useState<Form>(() => formOf(event, today, snap));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const weekStart = snap.settings.weekStart;
  const repeating = form.recurrence !== "never";
  const policy = POLICIES.find((p) => p.value === form.overlapPolicy)!;

  const creator = (command: Command<NewLabel>) => async (name: string) => {
    const id = crypto.randomUUID();
    const r = await dispatch(command, { id, name });
    if (r.ok) return id;
    setGeneral(r.error);
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(saveEvent, {
      id: event?.id,
      title: form.title,
      notes: form.notes,
      date: form.date,
      startMinute: minutesOf(form.start),
      endMinute: minutesOf(form.end),
      recurrence: form.recurrence,
      repeatUntil: repeating ? form.repeatUntil || undefined : undefined,
      overlapPolicy: form.overlapPolicy,
      categoryIds: form.categoryIds,
      tagIds: form.tagIds,
    });
    if (r.ok) {
      onSaved(event ? "Event saved." : `${form.title.trim()} added.`);
      return onClose();
    }
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  const repeatHelp = !repeating
    ? `Only on ${longDate(form.date)}.`
    : `${ruleBase({ date: form.date, recurrence: form.recurrence })}, from ${longDate(form.date)}${form.repeatUntil ? ` to ${longDate(form.repeatUntil)}` : " on"}.`;
  // Start and end share one message line under the row (the command reports them separately).
  const timeError = errors.startMinute || errors.endMinute;

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Title" id="ev-title" error={errors.title}>
        {(p) => <input {...p} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Chemistry lecture" autoFocus maxLength={80} />}
      </Field>

      <div className={s.timeRow}>
        <Field label={repeating ? "First day" : "Date"} id="ev-date" error={errors.date}>
          {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.date} onChange={(v) => v && set("date", v)} today={today} weekStart={weekStart} />}
        </Field>
        <Field label="Start" id="ev-start">
          {(p) => <TimeInput id={p.id} invalid={Boolean(errors.startMinute)} describedBy={timeError ? "ev-time-err" : undefined} value={form.start} onChange={(v) => set("start", v)} placeholder="9:00"
            onValidate={(m) => setErrors((x) => ({ ...x, startMinute: m ?? "" }))} />}
        </Field>
        <Field label="End" id="ev-end">
          {(p) => <TimeInput id={p.id} invalid={Boolean(errors.endMinute)} describedBy={timeError ? "ev-time-err" : undefined} value={form.end} onChange={(v) => set("end", v)} placeholder="10:30"
            onValidate={(m) => setErrors((x) => ({ ...x, endMinute: m ?? "" }))} />}
        </Field>
      </div>
      {timeError && <FieldError id="ev-time-err">{timeError}</FieldError>}

      <fieldset className={s.fieldset}>
        <legend className={s.legend}>Repeats</legend>
        <div className={s.repeatRow}>
          {REPEATS.map((r) => (
            <button key={r.value} type="button" className={s.chip} aria-pressed={form.recurrence === r.value} onClick={() => set("recurrence", r.value)}>{r.label}</button>
          ))}
          <div className={s.until}>
            <span className="sr-only" id="ev-until-label">Stops repeating (optional)</span>
            <DateInput id="ev-until" value={repeating ? form.repeatUntil : ""} onChange={(v) => set("repeatUntil", v)} today={today} weekStart={weekStart}
              placeholder={repeating ? "No end date" : "Until —"} clearable disabled={!repeating}
              invalid={Boolean(errors.repeatUntil)} describedBy={errors.repeatUntil ? "ev-until-err" : "ev-repeat-help"} />
          </div>
        </div>
        <p className={s.help} id="ev-repeat-help">{repeatHelp}</p>
        {errors.repeatUntil && <FieldError id="ev-until-err">{errors.repeatUntil}</FieldError>}
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend className={s.legend}>On the timebox</legend>
        <div className={s.repeatRow}>
          {POLICIES.map((p) => (
            <button key={p.value} type="button" className={s.chip} aria-pressed={form.overlapPolicy === p.value} onClick={() => set("overlapPolicy", p.value)}>{p.label}</button>
          ))}
        </div>
        <p className={s.help}>{policy.help}</p>
        {errors.overlapPolicy && <FieldError>{errors.overlapPolicy}</FieldError>}
      </fieldset>

      <div className={formStyles.row}>
        <Field label={`Categories (up to ${LIMITS.categories})`} id="ev-cats" error={errors.categoryIds}>
          {(p) => (
            <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={form.categoryIds} onChange={(v) => set("categoryIds", v)} max={LIMITS.categories}
              onCreate={creator(createCategory)} placeholder="School, Work…" options={snap.categories.map((c) => ({ value: c.id, label: c.name, color: colorVar(c.color) }))} />
          )}
        </Field>
        <Field label="Tags" id="ev-tags" error={errors.tagIds}>
          {(p) => (
            <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={form.tagIds} onChange={(v) => set("tagIds", v)}
              onCreate={creator(createTag)} placeholder="Lecture, Meeting…" options={snap.tags.map((t) => ({ value: t.id, label: t.name }))} />
          )}
        </Field>
      </div>
      <Field label="Notes (optional)" id="ev-notes">
        {(p) => <textarea {...p} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>

      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={event ? "check" : "plus"}>{event ? "Save changes" : "Create event"}</Button>
      </div>
    </form>
  );
}
