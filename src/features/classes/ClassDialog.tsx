"use client";
import { useRef, useState, type FormEvent } from "react";
import { CLASS_LIMITS, createClass, deletedBy, slotsOf, updateClass, type ClassInput } from "@/core/commands/classes";
import { weightTotal } from "@/core/grades";
import { CATEGORY_COLORS, type DateKey, type ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useClock, useDispatch } from "@/store/react";
import { Button, Dialog, Divider, Field, FieldError, formStyles } from "@/ui/parts";
import { Select } from "@/ui/pickers";
import { ClassMark } from "./bits";
import MeetingFields from "./MeetingFields";
import OwnWeights from "./OwnWeights";
import { useReorder } from "./useReorder";
import { decimal, meetingInput, meetingRows, nextClassColor, nextSemester, numberOf, semesterChoices, semesterFrom, semesterValue, termDays, titleList, weightNote } from "./view";
import s from "./classes.module.css";

interface Props {
  open: boolean;
  snap: Snapshot;
  /** The class to change. Missing means a new one. */
  editing?: ID;
  onClose: () => void;
  /** `hasParts` is false for a class saved without how it is graded. */
  onSaved: (id: ID, name: string, hasParts: boolean) => void;
}

/** Add a class, or change its name, goal, times and how it is graded. */
export default function ClassDialog({ open, ...rest }: Props) {
  return (
    <Dialog open={open} title={rest.editing ? "Edit class" : "New class"} onClose={rest.onClose}>
      {open && <ClassForm {...rest} />}
    </Dialog>
  );
}

/**
 * One line of the "How it's graded" table, as typed. `key` tells lines apart; `id` is set for a part that already exists.
 * `own` has the weights typed for single assignments, by their key in slotsOf, and `open` shows the boxes for them.
 */
interface PartRow { key: string; id?: ID; name: string; weight: string; count: string; dropLowest: string; own: Record<string, string>; open: boolean }

/** "Midterm is replaced by Final exam if higher". Both are keys of part lines. */
interface Swap { key: string; part: string; by: string }

const partName = (p: PartRow) => p.name.trim() || "New part";

const several = (p: PartRow) => numberOf(p.count) > 1;

/** What a new replacement line starts with: the final replacing a midterm if the class has them, else the last part replacing the first. */
function suggestSwap(parts: PartRow[], free: PartRow[]): Pick<Swap, "part" | "by"> | null {
  const by = parts.find((p) => /final/i.test(p.name)) ?? parts.at(-1);
  const part = free.find((p) => p !== by && /midterm/i.test(p.name)) ?? free.find((p) => p !== by);
  return by && part ? { part: part.key, by: by.key } : null;
}

/** Buttons that add a common part. */
const COMMON = ["Assignments", "Labs", "Quizzes", "Essays", "Midterm", "Participation", "Final exam"];
const COMMON_SHOWN = 5;

function ClassForm({ snap, editing, onClose, onSaved }: Omit<Props, "open">) {
  const dispatch = useDispatch();
  const clock = useClock();
  const existing = snap.classes.find((c) => c.id === editing);
  const inPart = (id: ID) => snap.assignments.filter((a) => a.partId === id);
  const nextKey = useRef(0);
  const row = (name: string, weight: string, count: string): PartRow => ({ key: `new-${nextKey.current++}`, name, weight, count, dropLowest: "0", own: {}, open: false });
  const [form, setForm] = useState(() => ({
    name: existing?.name ?? "",
    code: existing?.code ?? "",
    color: existing?.color ?? nextClassColor(snap),
    goal: existing ? (existing.goal === undefined ? "" : decimal(existing.goal)) : "80",
    semester: semesterValue(existing ? existing.semester : nextSemester(snap)),
    meetings: meetingRows(existing?.meetings),
    // Undefined until chosen here, so they can follow the semester.
    firstDay: existing?.firstDay as DateKey | "" | undefined,
    lastDay: existing?.lastDay as DateKey | "" | undefined,
    parts: existing
      ? existing.parts.map((p): PartRow => {
        const own = Object.fromEntries(inPart(p.id).flatMap((a) => (a.weight === undefined ? [] : [[a.id, String(a.weight)]])));
        return { key: p.id, id: p.id, name: p.name, weight: String(p.weight), count: String(inPart(p.id).length), dropLowest: String(p.dropLowest), own, open: Object.keys(own).length > 0 };
      })
      : [row("Assignments", "60", "5"), row("Final exam", "40", "1")],
    swaps: (existing?.parts ?? []).flatMap((p): Swap[] =>
      p.replacedBy && existing?.parts.some((x) => x.id === p.replacedBy) ? [{ key: p.id, part: p.id, by: p.replacedBy }] : []),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => { setForm((f) => ({ ...f, [k]: v })); setErrors({}); };
  const setPart = (key: string, change: Partial<PartRow>) => set("parts", form.parts.map((p) => (p.key === key ? { ...p, ...change } : p)));
  const order = useReorder(form.parts, (parts) => setForm((f) => ({ ...f, parts })), partName);
  const removePart = (key: string) => {
    setForm((f) => ({ ...f, parts: f.parts.filter((p) => p.key !== key), swaps: f.swaps.filter((x) => x.part !== key && x.by !== key) }));
    setErrors({});
  };
  // Each part can be replaced by one other, so a part with a line of its own isn't offered again.
  const replaceable = (except?: Swap) => form.parts.filter((p) => !form.swaps.some((x) => x !== except && x.part === p.key));
  const nextSwap = suggestSwap(form.parts, replaceable());
  const addSwap = () => nextSwap && set("swaps", [...form.swaps, { key: `swap-${nextKey.current++}`, ...nextSwap }]);
  const setSwap = (key: string, change: Partial<Swap>) => set("swaps", form.swaps.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const term = termDays(snap, form.semester);
  const days = { firstDay: form.firstDay ?? term.firstDay, lastDay: form.lastDay ?? term.lastDay };
  const total = weightTotal(form.parts.map((p) => ({ weight: numberOf(p.weight) || 0 })));
  const gone = existing ? deletedBy(snap, existing, form.parts.map((p) => ({ id: p.id, count: numberOf(p.count) || inPart(p.id ?? "").length }))) : [];
  const common = COMMON.filter((name) => !form.parts.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())).slice(0, COMMON_SHOWN);

  /** The assignments a line stands for, when there are several to weigh. */
  const slotsIn = (p: PartRow) => {
    const count = numberOf(p.count);
    return Number.isInteger(count) && count > 1 && count <= CLASS_LIMITS.perPart ? slotsOf(snap, { id: p.id, name: partName(p), count }) : [];
  };
  const ownOf = (p: PartRow) => Object.fromEntries(slotsIn(p).flatMap(({ key }) => (p.own[key]?.trim() ? [[key, numberOf(p.own[key])]] : [])));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const replacerAt = (key: string) => {
      const by = form.swaps.find((x) => x.part === key)?.by;
      return by === undefined ? undefined : form.parts.findIndex((p) => p.key === by);
    };
    const input: ClassInput = {
      name: form.name,
      code: form.code,
      color: form.color,
      goal: form.goal.trim() === "" ? undefined : numberOf(form.goal),
      semester: semesterFrom(form.semester),
      meetings: form.meetings.map(meetingInput),
      firstDay: days.firstDay || undefined,
      lastDay: days.lastDay || undefined,
      parts: form.parts.map((p) => ({ id: p.id, name: p.name, weight: numberOf(p.weight), count: numberOf(p.count), dropLowest: p.dropLowest.trim() === "" ? 0 : numberOf(p.dropLowest), replacedBy: replacerAt(p.key), weights: ownOf(p) })),
    };
    const id = editing ?? crypto.randomUUID();
    const r = await dispatch(editing ? updateClass : createClass, { id, ...input });
    if (r.ok) return onSaved(id, form.name.trim(), form.parts.length > 0);
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <div className={formStyles.row}>
        <Field label="Name" id="cl-name" error={errors.name}>
          {(p) => <input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Cell Biology" autoComplete="off" autoFocus />}
        </Field>
        <Field label="Code (optional)" id="cl-code" error={errors.code}>
          {(p) => <input {...p} value={form.code} onChange={(e) => set("code", e.target.value)} placeholder="BIOL 205" autoComplete="off" />}
        </Field>
      </div>
      <div className={formStyles.row}>
        <Field label="Semester (optional)" id="cl-semester" error={errors.semester}>
          {(p) => (
            <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.semester} onChange={(v) => set("semester", v)}
              options={clock ? semesterChoices(clock.today, existing?.semester) : []} />
          )}
        </Field>
        <Field label="Goal in % (optional)" id="cl-goal" error={errors.goal}>
          {(p) => <input {...p} inputMode="decimal" value={form.goal} onChange={(e) => set("goal", e.target.value)} placeholder="No goal" autoComplete="off" />}
        </Field>
      </div>
      <div className={s.fieldset} role="group" aria-labelledby="cl-color">
        <span className={s.fieldLabel} id="cl-color">Colour</span>
        <div className={s.swatches}>
          {CATEGORY_COLORS.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={form.color === c} onClick={() => set("color", c)}><ClassMark color={c} /></button>)}
        </div>
      </div>

      <Divider label="When it meets" />
      {clock && (
        <MeetingFields rows={form.meetings} {...days} today={clock.today} weekStart={snap.settings.weekStart} errors={errors} newKey={() => `new-${nextKey.current++}`}
          onRows={(meetings) => set("meetings", meetings)} onDays={(change) => { setForm((f) => ({ ...f, ...change })); setErrors({}); }} />
      )}

      <Divider label="How it’s graded" />
      <div ref={order.list} className={s.parts} role="group" aria-label="How it’s graded">
        {form.parts.length > 0 && <div className={s.partsHead} aria-hidden="true"><span /><span>Part</span><span>Weight %</span><span>How many</span><span>Drop low</span><span /><span /></div>}
        {form.parts.map((p) => {
          const name = partName(p);
          const graded = p.id !== undefined && inPart(p.id).some((a) => a.grade);
          const slots = slotsIn(p);
          const single = `cl-${p.key}-own`;
          return (
            <div key={p.key} className={`${s.partLine} ${order.held === p.key ? s.heldPart : ""}`} data-line="">
              <div className={s.partRow}>
                <button type="button" className={s.grip} aria-label={`Move ${name}`} aria-describedby="cl-move-keys" title="Drag to reorder" disabled={form.parts.length === 1}
                  onPointerDown={(e) => order.start(e, p.key)} onKeyDown={(e) => order.onKey(e, p.key)} />
                <input className={s.input} aria-label="Part" placeholder="Labs" autoComplete="off" value={p.name} onChange={(e) => setPart(p.key, { name: e.target.value })} />
                <span data-label="Weight %"><input className={s.input} inputMode="decimal" autoComplete="off" aria-label={`${name}: weight in percent`} value={p.weight} onChange={(e) => setPart(p.key, { weight: e.target.value })} /></span>
                <span data-label="How many"><input className={s.input} inputMode="numeric" autoComplete="off" aria-label={`${name}: how many`} value={p.count} onChange={(e) => setPart(p.key, { count: e.target.value })} /></span>
                <span data-label="Drop lowest"><input className={s.input} inputMode="numeric" autoComplete="off" aria-label={`${name}: how many of the lowest are dropped`} value={p.dropLowest} onChange={(e) => setPart(p.key, { dropLowest: e.target.value })} /></span>
                {slots.length ? (
                  <Button icon={p.open ? "up" : "down"} aria-label={`${name}: weight of each one`} title="Weight of each one" aria-expanded={p.open} aria-controls={p.open ? single : undefined} onClick={() => setPart(p.key, { open: !p.open })} />
                ) : <span />}
                <Button icon="close" aria-label={`Remove ${name}`} title={graded ? "It has grades" : undefined} disabled={graded} onClick={() => removePart(p.key)} />
              </div>
              {p.open && slots.length > 0 && (
                <OwnWeights id={single} name={name} weight={numberOf(p.weight)} dropLowest={numberOf(p.dropLowest) || 0} slots={slots} own={p.own} onChange={(own) => setPart(p.key, { own })} />
              )}
            </div>
          );
        })}
      </div>
      <p className="sr-only" id="cl-move-keys">Up and down arrow keys move it.</p>
      <p className="sr-only" role="status">{order.said}</p>
      <div className={s.chips}>
        <Button size="small" icon="plus" onClick={() => set("parts", [...form.parts, row("", "", "1")])}>Add a part</Button>
        {common.map((name) => <button key={name} type="button" className={s.chip} onClick={() => set("parts", [...form.parts, row(name, "", name.endsWith("s") ? "4" : "1")])}>{name}</button>)}
      </div>
      {form.swaps.map((x) => {
        const name = partName(form.parts.find((p) => p.key === x.part)!);
        return (
          <div key={x.key} className={s.swap} role="group" aria-label={`${name} can be replaced`}>
            <label className="sr-only" htmlFor={`cl-${x.key}-part`}>Grade that can be replaced</label>
            <Select id={`cl-${x.key}-part`} value={x.part} options={replaceable(x).map((p) => ({ value: p.key, label: several(p) ? `Lowest of ${partName(p)}` : partName(p) }))}
              onChange={(part) => setSwap(x.key, { part, by: part === x.by ? x.part : x.by })} />
            <label htmlFor={`cl-${x.key}-by`}>replaced by</label>
            <Select id={`cl-${x.key}-by`} value={x.by} options={form.parts.filter((p) => p.key !== x.part).map((p) => ({ value: p.key, label: several(p) ? `${partName(p)} average` : partName(p) }))}
              onChange={(by) => setSwap(x.key, { by })} />
            <span>if higher</span>
            <Button icon="close" aria-label={`Stop replacing ${name}`} onClick={() => set("swaps", form.swaps.filter((y) => y.key !== x.key))} />
          </div>
        );
      })}
      {nextSwap && <div className={s.chips}><Button size="small" icon="plus" onClick={addSwap}>Let one grade replace another</Button></div>}
      {/* One strip that always has room for the warning, so the window doesn't move while the user types. */}
      <p className={s.total} data-ok={total === 100 && gone.length === 0} data-none={form.parts.length === 0 && gone.length === 0} role="status">
        {form.parts.length > 0 && <b>{decimal(total)}%</b>}
        <span>{form.parts.length ? weightNote(total) : "Nothing here yet. You can add it later with Edit class."}{gone.length > 0 && <strong>Saving deletes {titleList(gone)}, not graded yet.</strong>}</span>
      </p>
      {errors.parts && <FieldError>{errors.parts}</FieldError>}
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={editing ? "check" : "plus"}>{editing ? "Save" : "Add class"}</Button>
      </div>
    </form>
  );
}
