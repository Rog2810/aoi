"use client";
import { useState } from "react";
import type { Ctx } from "@/core/command";
import type { DateKey } from "@/core/model";
import { dayName, duration } from "@/ui/format";
import { Button, Dialog, Field, formStyles } from "@/ui/parts";
import { DateInput, TimeInput } from "@/ui/pickers";
import { parseTimeText, TIME_HINT } from "@/ui/timeText";
import { planDrop, range, type Drop, type Dragged } from "./view";
import s from "./timebox.module.css";

export interface ScheduleTarget { what: Exclude<Dragged, { kind: "resize" }>; title: string; date: DateKey }

interface Props {
  target: ScheduleTarget | null;
  ctx: Ctx;
  today: DateKey;
  onClose: () => void;
  /** Places it; `minutes` is set when only part of it fits. Resolves with an error message, or null on success. */
  onPlace: (target: ScheduleTarget, date: DateKey, drop: Extract<Drop, { ok: true }>) => Promise<string | null>;
}

/**
 * The keyboard way to place a session: pick a day, type a start time. Times before the day-end hour count as the
 * small hours of that day ("01:00" = after midnight). If only part fits, it offers to place that part.
 */
export default function ScheduleDialog({ target, ctx, today, onClose, onPlace }: Props) {
  return (
    <Dialog open={target !== null} title={target ? `Schedule ${target.title}` : "Schedule"} onClose={onClose}>
      {target && <Form key={`${target.title}-${target.date}`} target={target} ctx={ctx} today={today} onClose={onClose} onPlace={onPlace} />}
    </Dialog>
  );
}

function Form({ target, ctx, today, onClose, onPlace }: Props & { target: ScheduleTarget }) {
  const [date, setDate] = useState<DateKey>(target.date);
  const [time, setTime] = useState("");
  const [error, setError] = useState<string>();
  const dayEnd = ctx.snap.settings.dayEndMinute;

  const parsed = parseTimeText(time);
  const minute = parsed ? Number(parsed.slice(0, 2)) * 60 + Number(parsed.slice(3)) : null;
  const start = minute === null ? null : minute < dayEnd ? minute + 24 * 60 : minute; // small hours belong to this day
  const drop = start === null ? null : planDrop(ctx, date, target.what, start);

  /** Places it all; placing only part needs the explicit "Place 30 min" button (allowPart). */
  const place = async (d: Drop | null, allowPart = false) => {
    if (parsed === null) return setError(TIME_HINT);
    if (!d) return setError("Type a start time.");
    if (!d.ok) return setError(d.problem);
    if (d.part && !allowPart) return setError("Only part of it fits there. Use the button above, or choose another time.");
    const problem = await onPlace(target, date, d);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <form className={formStyles.form} onSubmit={(e) => { e.preventDefault(); void place(drop); }} noValidate>
      <div className={formStyles.row}>
        <Field label="Day" id="sd-day">
          {(p) => <DateInput id={p.id} value={date} onChange={(v) => { setDate(v || today); setError(undefined); }} today={today} weekStart={ctx.snap.settings.weekStart} />}
        </Field>
        <Field label="Start time" id="sd-time" error={error}>
          {(p) => <TimeInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={time} onChange={(v) => { setTime(v); setError(undefined); }} onValidate={(m) => setError(m)} />}
        </Field>
      </div>
      <p className={s.preview} role="status">
        {drop === null
          ? `${duration(target.what.minutes)}. Type a start time; 00:00 to ${String(Math.floor(dayEnd / 60)).padStart(2, "0")}:00 means after midnight.`
          : drop.ok && !drop.part
            ? `${dayName(date, today)} ${range(drop.start, drop.end)}`
            : drop.ok
              ? null
              : drop.problem}
      </p>
      {drop?.ok && drop.part && (
        <div className={s.partOffer}>
          <span style={{ flex: 1 }}>Only {duration(drop.end - drop.start)} of {duration(drop.total)} fits from {range(drop.start, drop.end).slice(0, 5)}. Place that part and keep the rest unscheduled?</span>
          <Button size="small" variant="primary" onClick={() => void place(drop, true)}>Place {duration(drop.end - drop.start)}</Button>
        </div>
      )}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="calendar" disabled={Boolean(drop?.ok && drop.part)}>Place</Button>
      </div>
    </form>
  );
}
