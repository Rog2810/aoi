"use client";
import { useState, type FormEvent } from "react";
import { createReminder, deleteReminder, doneReminder, undoReminder, updateReminder } from "@/core/commands/home";
import type { DateKey, ID, Reminder } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { addDays } from "@/lib/dates";
import { useDispatch } from "@/store/react";
import { longDate, plural } from "@/ui/format";
import { Button, Dialog, Divider, Field, Panel, RemainingBadge, SidePanel, formStyles } from "@/ui/parts";
import { reminderCards, reminderStatus } from "./view";
import s from "./home.module.css";

type Dispatch = ReturnType<typeof useDispatch>;

/**
 * Things that repeat with no deadline (laundry, calling family): days since each was last done, in two rows of
 * small cards. Clicking a card opens its details, where it can be edited or removed.
 */
export default function Reminders({ snap, today, onError }: { snap: Snapshot; today: DateKey; onError: (message: string) => void }) {
  const dispatch = useDispatch();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<ID | null>(null);
  const cards = reminderCards(snap, today);
  const opened = snap.reminders.find((r) => r.id === openId);

  const act = async (p: ReturnType<Dispatch>) => {
    const r = await p;
    if (!r.ok) onError(r.error);
  };

  return (
    <Panel
      title="Reminders"
      id="reminders"
      code="06 / LOOP"
      decor
      guide="reminders"
      style={{ gridArea: "reminders" }}
      actions={<Button size="small" icon="plus" aria-label="New reminder" onClick={() => setAdding(true)} />}
    >
      {cards.length === 0 ? (
        <p className={s.empty}>No reminders. Add things you do every so often, like laundry.</p>
      ) : (
        <div className={s.rail} role="region" aria-label="Reminders, scrolls sideways" tabIndex={0} data-scroll="drag">
          {cards.map(({ reminder: r, days, doneToday, status }) => (
            <article key={r.id} className={`${s.rc} ${r.id === openId ? s.rcOpen : ""}`}>
              {/* The title button covers the whole card, so clicking anywhere on it opens the details. */}
              <h3>
                <button type="button" className={s.rcOpenBtn} onClick={() => setOpenId(r.id)} title={r.title}
                  aria-label={`${r.title}, ${doneToday ? "done today" : `${plural(days, "day")} since last done`}${status === "due" ? ", due today" : status === "overdue" ? ", overdue" : ""}. Open details.`}>
                  {r.title}
                </button>
              </h3>
              <span className={s.count} aria-hidden="true">
                <b className={`${s.big} ${status === "due" ? s.warn : status === "overdue" ? s.late : ""}`}>{days}</b>
                <span className={s.lbl}>{doneToday ? "Done today" : "Days since"}</span>
              </span>
              <span className={s.rcAction}>
                {doneToday ? (
                  <Button size="small" icon="undo" disabled={!r.previousDoneDay} onClick={() => void act(dispatch(undoReminder, { id: r.id }))}>Undo</Button>
                ) : (
                  <Button size="small" icon="check" onClick={() => void act(dispatch(doneReminder, { id: r.id }))}>Done</Button>
                )}
              </span>
            </article>
          ))}
        </div>
      )}

      {opened && <ReminderDetail key={opened.id} reminder={opened} today={today} onClose={() => setOpenId(null)} act={act} />}
      <ReminderDialog open={adding} onClose={() => setAdding(false)} />
    </Panel>
  );
}

/** A reminder's details in the side panel: how long since, how often, when it's next due, and its actions. */
function ReminderDetail({ reminder: r, today, onClose, act }: { reminder: Reminder; today: DateKey; onClose: () => void; act: (p: ReturnType<Dispatch>) => Promise<void> }) {
  const dispatch = useDispatch();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { days, status } = reminderStatus(r, today);
  const nextDue = addDays(r.lastDoneDay, r.everyDays);
  const doneToday = r.lastDoneDay === today;
  const badge = status === "overdue" ? { label: "Overdue", value: plural(days - r.everyDays, "day"), late: true } : status === "due" ? { label: "Due", value: "Today" } : { label: "Next due", value: longDate(nextDue) };

  return (
    <SidePanel title={r.title} onClose={onClose}>
      <div className={s.detailSub}>
        <RemainingBadge {...badge} />
      </div>
      <Divider label="Details" />
      <dl className={s.kv}>
        <dt>Every</dt><dd>{plural(r.everyDays, "day")}</dd>
        <dt>Days since</dt><dd>{doneToday ? "Done today" : days}</dd>
        <dt>Last done</dt><dd>{longDate(r.lastDoneDay)}</dd>
        <dt>{status === "overdue" ? "Was due" : "Next due"}</dt><dd>{longDate(nextDue)}</dd>
      </dl>
      <div className={s.panelActions}>
        <Button onClick={() => setEditing(true)}>Edit</Button>
        <Button variant="danger" onClick={() => setRemoving(true)}>Remove</Button>
        {doneToday ? (
          <Button variant="primary" icon="undo" disabled={!r.previousDoneDay} onClick={() => void act(dispatch(undoReminder, { id: r.id }))}>Undo</Button>
        ) : (
          <Button variant="primary" icon="check" onClick={() => void act(dispatch(doneReminder, { id: r.id }))}>Done</Button>
        )}
      </div>

      <ReminderDialog open={editing} reminder={r} onClose={() => setEditing(false)} />
      <Dialog open={removing} title="Remove this reminder?" onClose={() => setRemoving(false)}>
        <p>“{r.title}” will be removed. This can't be undone.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setRemoving(false)}>Keep it</Button>
          <Button variant="danger" onClick={async () => { await act(dispatch(deleteReminder, { id: r.id })); setRemoving(false); onClose(); }}>Remove</Button>
        </div>
      </Dialog>
    </SidePanel>
  );
}

/** New reminder, or (with `reminder`) edit its name and how often it's due. */
function ReminderDialog({ open, reminder, onClose }: { open: boolean; reminder?: Reminder; onClose: () => void }) {
  return (
    <Dialog open={open} title={reminder ? "Edit reminder" : "New reminder"} onClose={onClose}>
      {open && <ReminderForm reminder={reminder} onClose={onClose} />}
    </Dialog>
  );
}

function ReminderForm({ reminder, onClose }: { reminder?: Reminder; onClose: () => void }) {
  const dispatch = useDispatch();
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [every, setEvery] = useState(reminder ? String(reminder.everyDays) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const everyDays = /^\d{1,3}$/.test(every.trim()) ? Number(every.trim()) : NaN;
    const r = reminder
      ? await dispatch(updateReminder, { id: reminder.id, title, everyDays })
      : await dispatch(createReminder, { id: crypto.randomUUID(), title, everyDays });
    if (!r.ok) return setErrors(r.fields ?? { title: r.error });
    onClose();
  };
  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Name" id="reminder-title" error={errors.title}>
        {(p) => <input {...p} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wash sheets" autoFocus maxLength={60} />}
      </Field>
      <Field label="Every (days)" id="reminder-every" error={errors.everyDays}>
        {(p) => <input {...p} inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} placeholder="30" />}
      </Field>
      <p className={s.empty} style={{ padding: 0 }}>
        How often it should be done. The count turns orange on that day and red after it.
        {reminder ? " Changing it keeps the count where it is." : " It starts at 0; press Done each time you do it."}
      </p>
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={reminder ? "check" : "plus"}>{reminder ? "Save changes" : "Add reminder"}</Button>
      </div>
    </form>
  );
}
