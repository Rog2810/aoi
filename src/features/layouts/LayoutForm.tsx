"use client";
import { useState, type CSSProperties, type FormEvent } from "react";
import { createLayout, LAYOUT_NAME_MAX } from "@/core/commands/layouts";
import { COLS, ROWS } from "@/core/layout";
import type { ID, Layout, PlacedWidget } from "@/core/model";
import { widgetById } from "@/features/home/widgets";
import { useDispatch, useSnapshot } from "@/store/react";
import { Button, Field, formStyles } from "@/ui/parts";
import { freeName, STARTERS, type Starter } from "./starters";
import s from "./layouts.module.css";

/** A small drawing of where a layout's widgets sit. */
function MiniMap({ widgets }: { widgets: PlacedWidget[] }) {
  return (
    <span className={s.mini} aria-hidden="true">
      {widgets.map((p) => (
        <i key={p.widget} style={{ left: `${(p.x / COLS) * 100}%`, top: `${(p.y / ROWS) * 100}%`, width: `${(p.w / COLS) * 100}%`, height: `${(p.h / ROWS) * 100}%` } as CSSProperties} />
      ))}
    </span>
  );
}

/** New layout: pick a starting point and a name. `current` adds "Copy of ..." as a starting point. */
export default function LayoutForm({ layouts, current, onCreated, onCancel }: { layouts: Layout[]; current?: Layout; onCreated: (id: ID) => void; onCancel?: () => void }) {
  const dispatch = useDispatch();
  // While Classes is hidden, a page about classes would be mostly empty.
  const hidden = useSnapshot()?.settings.showClasses === false;
  const ready = STARTERS.filter((x) => !hidden || !x.widgets.some((p) => widgetById(p.widget)?.classes));
  const starters: Starter[] = current
    ? [...ready, { id: "copy", name: `${current.name} copy`.slice(0, LAYOUT_NAME_MAX), about: `The same as ${current.name}.`, widgets: current.widgets }]
    : ready;
  const [from, setFrom] = useState(starters[0].id);
  // Until the user types a name, it follows the starting point.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const starter = starters.find((x) => x.id === from) ?? starters[0];
  const name = typed ?? freeName(starter.name, layouts);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const id = crypto.randomUUID();
    const r = await dispatch(createLayout, { id, name, widgets: starter.widgets });
    if (!r.ok) return setError(r.fields?.name ?? r.error);
    onCreated(id);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <fieldset className={s.starters}>
        <legend className={s.legend}>Start from</legend>
        {starters.map((x) => (
          <label key={x.id} className={s.starter}>
            <input type="radio" name="layout-starter" value={x.id} checked={x.id === from} onChange={() => { setFrom(x.id); setError(undefined); }} />
            <MiniMap widgets={x.widgets} />
            <b>{x.id === "blank" ? "Blank" : x.id === "home" ? "Same as Home" : x.id === "copy" ? `Copy of ${current?.name}` : x.name}</b>
            <span>{x.about}</span>
          </label>
        ))}
      </fieldset>
      <Field label="Name" id="layout-name" error={error}>
        {(p) => <input {...p} value={name} onChange={(e) => { setTyped(e.target.value); setError(undefined); }} maxLength={LAYOUT_NAME_MAX} autoComplete="off" />}
      </Field>
      <div className={formStyles.actions}>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" icon="plus">Create layout</Button>
      </div>
    </form>
  );
}
