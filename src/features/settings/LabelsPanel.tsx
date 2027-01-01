"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createCategory, createTag, createTaskType, labelUses, recolorCategory, reorderLabels, type LabelKind } from "@/core/commands/labels";
import { CATEGORY_COLORS, type Category, type CategoryColor, type ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { Button, CatMark, Field, Panel, Tabs } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { KIND_WORDS, sortedLabels, usesText, type Label } from "./view";
import s from "./settings.module.css";

const HELP: Record<LabelKind, string> = {
  category: "Up to two per task or event; the first one’s colour marks it everywhere. Drag (or use the arrows) to set the order used in pickers and filters. Click a card for its details and notes, the diamond to recolour it.",
  tag: "Free labels, as many per task or event as you like. Drag (or use the arrows) to set the order used in pickers. Click a card for its details and notes.",
  type: "One per task. Finished tasks of a type suggest estimates for new ones (“Lab report usually takes about 3 h”). Sorted A–Z. Click a card for its details and notes.",
};
const CREATE = { category: createCategory, tag: createTag, type: createTaskType };

interface Props {
  snap: Snapshot;
  kind: LabelKind;
  onKind: (kind: LabelKind) => void;
  selected: ID | null;
  onOpen: (id: ID) => void;
  askMerge: (label: Label) => void;
  askDelete: (label: Label) => void;
  onNotice: Notice;
}

/** Categories, tags and task types: one tab each, a box to add a new one, and a card per label. */
export default function LabelsPanel({ snap, kind, onKind, selected, onOpen, askMerge, askDelete, onNotice }: Props) {
  const dispatch = useDispatch();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [dragId, setDragId] = useState<ID | null>(null);
  const [overId, setOverId] = useState<ID | null>(null);
  const labels = sortedLabels(snap, kind);
  const sortable = kind !== "type"; // task types have no order of their own
  const words = KIND_WORDS[kind];

  /** Saves a new order: `from` moves to where `to` is. Used by drag and drop and by the arrow buttons. */
  const move = async (from: ID, to: ID) => {
    if (kind === "type" || from === to) return;
    const ids = labels.map((x) => x.id);
    ids.splice(ids.indexOf(to), 0, ...ids.splice(ids.indexOf(from), 1));
    const r = await dispatch(reorderLabels, { kind, ids });
    if (!r.ok) onNotice(r.error, "error");
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(CREATE[kind], { id: crypto.randomUUID(), name });
    if (!r.ok) return setError(r.error);
    onNotice(`${name.trim()} added.`);
    setName("");
    setError(undefined);
  };

  return (
    <Panel title="Labels" id="settings-labels" style={{ gridArea: "labels" }} guide="settings-labels">
      <div className={s.tabs}>
        <Tabs<LabelKind> idBase="labels" label="Kind of label" value={kind} onChange={onKind}
          tabs={(["category", "tag", "type"] as const).map((k) => ({ id: k, label: KIND_WORDS[k].many, count: sortedLabels(snap, k).length }))} />
      </div>
      {/* Above the list, so it stays in view however long the list or the page gets. */}
      <form className={s.add} onSubmit={add} noValidate>
        <Field label={`New ${words.one}`} id="label-new" error={error}>
          {(p) => <input {...p} value={name} onChange={(e) => { setName(e.target.value); setError(undefined); }} placeholder={`New ${words.one}`} maxLength={40} />}
        </Field>
        <Button type="submit" variant="primary" icon="plus" style={{ marginTop: 16 }}>Add</Button>
      </form>
      <p className={s.help}>{HELP[kind]}</p>

      <div id="labels-panel" role="tabpanel" aria-labelledby={`labels-tab-${kind}`} className={s.list} data-scroll="">
        {labels.length === 0 && <p className={s.empty}>None yet. Add one above, or create them while filling in a task or event.</p>}
        {labels.map((x, i) => {
          const uses = usesText(labelUses(snap, kind, x.id));
          const cls = [s.row, kind !== "category" && s.noColor, x.id === selected && s.selected, x.id === dragId && s.dragging, x.id === overId && x.id !== dragId && s.dropTarget].filter(Boolean).join(" ");
          return (
            <div
              key={x.id}
              className={cls}
              // HTML drag and drop: the card is draggable; dropping it on another card moves it there.
              draggable={sortable}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragId(x.id); }}
              onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setOverId(x.id); }}
              onDrop={(e) => { e.preventDefault(); if (dragId) void move(dragId, x.id); }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}
            >
              {/* The whole card opens the details. It's drawn underneath; the controls below sit on top of it. */}
              <button type="button" className={s.open} onClick={() => onOpen(x.id)} aria-label={`${x.name}, ${uses}. Open details.`} />
              {sortable ? <span className={s.grip} aria-hidden="true" title="Drag to reorder" /> : <span aria-hidden="true" />}
              {kind === "category" && <ColorButton category={x as Category} onPick={async (color) => { const r = await dispatch(recolorCategory, { id: x.id, color }); if (!r.ok) onNotice(r.error, "error"); }} />}
              <span className={s.label}>{x.name}</span>
              <span className={`${s.uses} ${uses === "Not used" ? s.unused : ""}`}>{uses}</span>
              <span className={s.rowButtons}>
                {sortable && (
                  <>
                    <Button size="small" icon="up" aria-label={`Move ${x.name} up`} disabled={i === 0} onClick={() => void move(x.id, labels[i - 1].id)} />
                    <Button size="small" icon="down" aria-label={`Move ${x.name} down`} disabled={i === labels.length - 1} onClick={() => void move(x.id, labels[i + 1].id)} />
                  </>
                )}
                <Button size="small" onClick={() => askMerge(x)}>Merge</Button>
                <Button size="small" variant="danger" onClick={() => askDelete(x)}>Delete</Button>
              </span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/**
 * The colour diamond and its palette. The palette is a popover (the Popover API): the browser opens it in the
 * top layer and closes it on Esc or a click outside. `popoverTarget` on the button wires the two together.
 */
function ColorButton({ category, onPick }: { category: Category; onPick: (color: CategoryColor) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = `palette-${category.id}`;
  // Each time it opens, put it just under the diamond.
  useEffect(() => {
    const p = pop.current;
    if (!p) return;
    const place = (e: Event) => {
      if ((e as ToggleEvent).newState !== "open" || !button.current) return;
      const r = button.current.getBoundingClientRect();
      p.style.left = `${Math.min(r.left, window.innerWidth - 230)}px`;
      p.style.top = `${r.bottom + 6}px`;
    };
    p.addEventListener("toggle", place);
    return () => p.removeEventListener("toggle", place);
  }, []);
  return (
    <>
      <button ref={button} type="button" className={s.swatch} popoverTarget={id} aria-label={`Colour of ${category.name}: ${category.color}. Change.`}>
        <CatMark color={colorVar(category.color)} />
      </button>
      <div ref={pop} id={id} popover="auto" className={s.palette} role="dialog" aria-label={`Colour for ${category.name}`}>
        <span className={s.paletteTitle}>Colour · {category.name}</span>
        {CATEGORY_COLORS.map((c) => (
          <button key={c} type="button" className={s.color} aria-pressed={c === category.color} onClick={() => { onPick(c); pop.current?.hidePopover(); }}>
            <span className={s.big} style={{ background: colorVar(c), clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" }} />
            {c}
          </button>
        ))}
      </div>
    </>
  );
}
