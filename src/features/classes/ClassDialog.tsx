"use client";
import { useRef, useState, type FormEvent } from "react";
import { createClass, deletedBy, updateClass, type ClassInput } from "@/core/commands/classes";
import { weightTotal } from "@/core/grades";
import { CATEGORY_COLORS, type ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { Button, Dialog, Divider, Field, FieldError, formStyles } from "@/ui/parts";
import { ClassMark } from "./bits";
import { useReorder } from "./useReorder";
import { decimal, nextClassColor, numberOf, titleList, weightNote } from "./view";
import s from "./classes.module.css";

interface Props {
  open: boolean;
  snap: Snapshot;
  /** The class to change. Missing means a new one. */
  editing?: ID;
  onClose: () => void;
  onSaved: (id: ID, name: string) => void;
}

/** Add a class, or change its name, goal and how it is graded. */
export default function ClassDialog({ open, ...rest }: Props) {
  return (
    <Dialog open={open} title={rest.editing ? "Edit class" : "New class"} onClose={rest.onClose}>
      {open && <ClassForm {...rest} />}
    </Dialog>
  );
}

/** One line of the "How it's graded" table, as typed. `key` tells lines apart; `id` is set for a part that already exists. */
interface PartRow { key: string; id?: ID; name: string; weight: string; count: string; dropLowest: string }

const partName = (p: PartRow) => p.name.trim() || "New part";

/** Buttons that add a common part. */
const COMMON = ["Assignments", "Labs", "Quizzes", "Essays", "Midterm", "Participation", "Final exam"];
const COMMON_SHOWN = 5;

function ClassForm({ snap, editing, onClose, onSaved }: Omit<Props, "open">) {
  const dispatch = useDispatch();
  const existing = snap.classes.find((c) => c.id === editing);
  const inPart = (id: ID) => snap.assignments.filter((a) => a.partId === id);
  const nextKey = useRef(0);
  const row = (name: string, weight: string, count: string): PartRow => ({ key: `new-${nextKey.current++}`, name, weight, count, dropLowest: "0" });
  const [form, setForm] = useState(() => ({
    name: existing?.name ?? "",
    code: existing?.code ?? "",
    color: existing?.color ?? nextClassColor(snap),
    goal: existing ? (existing.goal === undefined ? "" : decimal(existing.goal)) : "80",
    parts: existing
      ? existing.parts.map((p): PartRow => ({ key: p.id, id: p.id, name: p.name, weight: String(p.weight), count: String(inPart(p.id).length), dropLowest: String(p.dropLowest) }))
      : [row("Assignments", "60", "5"), row("Final exam", "40", "1")],
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => { setForm((f) => ({ ...f, [k]: v })); setErrors({}); };
  const setPart = (key: string, change: Partial<PartRow>) => set("parts", form.parts.map((p) => (p.key === key ? { ...p, ...change } : p)));
  const order = useReorder(form.parts, (parts) => setForm((f) => ({ ...f, parts })), partName);
  const total = weightTotal(form.parts.map((p) => ({ weight: numberOf(p.weight) || 0 })));
  const gone = existing ? deletedBy(snap, existing, form.parts.map((p) => ({ id: p.id, count: numberOf(p.count) || inPart(p.id ?? "").length }))) : [];
  const common = COMMON.filter((name) => !form.parts.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())).slice(0, COMMON_SHOWN);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input: ClassInput = {
      name: form.name,
      code: form.code,
      color: form.color,
      goal: form.goal.trim() === "" ? undefined : numberOf(form.goal),
      parts: form.parts.map((p) => ({ id: p.id, name: p.name, weight: numberOf(p.weight), count: numberOf(p.count), dropLowest: p.dropLowest.trim() === "" ? 0 : numberOf(p.dropLowest) })),
    };
    const id = editing ?? crypto.randomUUID();
    const r = await dispatch(editing ? updateClass : createClass, { id, ...input });
    if (r.ok) return onSaved(id, form.name.trim());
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
      <div className={s.pair}>
        <div className={s.fieldset} role="group" aria-labelledby="cl-color">
          <span className={s.fieldLabel} id="cl-color">Colour</span>
          <div className={s.swatches}>
            {CATEGORY_COLORS.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={form.color === c} onClick={() => set("color", c)}><ClassMark color={c} /></button>)}
          </div>
        </div>
        <Field label="Goal in % (optional)" id="cl-goal" error={errors.goal}>
          {(p) => <input {...p} inputMode="decimal" value={form.goal} onChange={(e) => set("goal", e.target.value)} placeholder="No goal" autoComplete="off" />}
        </Field>
      </div>

      <Divider label="How it’s graded" />
      <div ref={order.list} className={s.parts} role="group" aria-label="How it’s graded">
        <div className={s.partsHead} aria-hidden="true"><span /><span>Part</span><span>Weight %</span><span>How many</span><span>Drop low</span><span /></div>
        {form.parts.map((p) => {
          const name = partName(p);
          const graded = p.id !== undefined && inPart(p.id).some((a) => a.grade);
          return (
            <div key={p.key} className={`${s.partRow} ${order.held === p.key ? s.heldPart : ""}`} data-line="">
              <button type="button" className={s.grip} aria-label={`Move ${name}`} aria-describedby="cl-move-keys" title="Drag to reorder" disabled={form.parts.length === 1}
                onPointerDown={(e) => order.start(e, p.key)} onKeyDown={(e) => order.onKey(e, p.key)} />
              <input className={s.input} aria-label="Part" placeholder="Labs" autoComplete="off" value={p.name} onChange={(e) => setPart(p.key, { name: e.target.value })} />
              <span data-label="Weight %"><input className={s.input} inputMode="decimal" autoComplete="off" aria-label={`${name}: weight in percent`} value={p.weight} onChange={(e) => setPart(p.key, { weight: e.target.value })} /></span>
              <span data-label="How many"><input className={s.input} inputMode="numeric" autoComplete="off" aria-label={`${name}: how many`} value={p.count} onChange={(e) => setPart(p.key, { count: e.target.value })} /></span>
              <span data-label="Drop lowest"><input className={s.input} inputMode="numeric" autoComplete="off" aria-label={`${name}: how many of the lowest are dropped`} value={p.dropLowest} onChange={(e) => setPart(p.key, { dropLowest: e.target.value })} /></span>
              <Button icon="close" aria-label={`Remove ${name}`} title={graded ? "It has grades" : undefined} disabled={graded || form.parts.length === 1} onClick={() => set("parts", form.parts.filter((x) => x.key !== p.key))} />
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
      {/* One strip that always has room for the warning, so the window doesn't move while the user types. */}
      <p className={s.total} data-ok={total === 100 && gone.length === 0} role="status">
        <b>{decimal(total)}%</b>
        <span>{weightNote(total)}{gone.length > 0 && <strong>Saving deletes {titleList(gone)}, not graded yet.</strong>}</span>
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
