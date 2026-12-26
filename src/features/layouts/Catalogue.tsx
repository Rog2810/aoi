"use client";
import type { PointerEvent } from "react";
import { WIDGETS } from "@/features/home/widgets";
import { Icon } from "@/ui/icons";
import { Button, Panel } from "@/ui/parts";
import s from "./layouts.module.css";

/** Every widget there is, in a scrolling list. Drag one onto the page or press Add; one already there can be removed. */
export default function Catalogue({ placed, showClasses, onDragStart, onAdd, onRemove }: {
  placed: string[];
  /** While Classes is hidden, its widgets are listed only if they are on the page already. */
  showClasses: boolean;
  onDragStart?: (e: PointerEvent<HTMLElement>, widget: string) => void;
  onAdd: (widget: string) => void;
  onRemove: (widget: string) => void;
}) {
  const list = WIDGETS.filter((w) => showClasses || !w.classes || placed.includes(w.id));
  return (
    <Panel title="Widgets" id="layouts-widgets" count={list.length} className={s.catalogue} guide="layouts-catalogue">
      <ul className={s.cards} data-scroll="">
        {list.map((w) => {
          const on = placed.includes(w.id);
          return (
            <li key={w.id} className={`${s.card} ${on ? s.cardOn : onDragStart ? s.cardDrag : ""}`} onPointerDown={on || !onDragStart ? undefined : (e) => onDragStart(e, w.id)}>
              <Icon name={w.icon} size={20} />
              <b>{w.name}</b>
              {on
                ? <Button size="small" aria-label={`Remove ${w.name}`} onClick={() => onRemove(w.id)}>Remove</Button>
                : <Button size="small" icon="plus" aria-label={`Add ${w.name}`} onClick={() => onAdd(w.id)}>Add</Button>}
              <p>{w.about}</p>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
