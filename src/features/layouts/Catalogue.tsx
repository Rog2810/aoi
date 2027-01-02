"use client";
import type { PointerEvent } from "react";
import { WIDGETS } from "@/features/home/widgets";
import { Icon } from "@/ui/icons";
import { Button } from "@/ui/parts";
import s from "./layouts.module.css";

/**
 * Every widget there is, above the page while editing. Drag one onto the page or press its plus; one already there
 * can be taken off. Pointing at one says what it shows (`onAbout`).
 */
export default function Catalogue({ placed, showClasses, onDragStart, onAdd, onRemove, onAbout }: {
  placed: string[];
  /** While Classes is hidden, its widgets are listed only if they are on the page already. */
  showClasses: boolean;
  onDragStart?: (e: PointerEvent<HTMLElement>, widget: string) => void;
  onAdd: (widget: string) => void;
  onRemove: (widget: string) => void;
  onAbout: (about?: string) => void;
}) {
  const list = WIDGETS.filter((w) => showClasses || !w.classes || placed.includes(w.id));
  return (
    <ul className={s.cards} aria-label="Widgets" data-guide="layouts-catalogue">
      {list.map((w) => {
        const on = placed.includes(w.id);
        const tell = () => onAbout(w.about);
        const hush = () => onAbout(undefined);
        return (
          <li
            key={w.id} className={`${s.card} ${on ? s.cardOn : onDragStart ? s.cardDrag : ""}`}
            onPointerDown={on || !onDragStart ? undefined : (e) => onDragStart(e, w.id)}
            onPointerEnter={tell} onPointerLeave={hush} onFocus={tell} onBlur={hush}
          >
            <Icon name={w.icon} size={18} />
            <b>{w.name}</b>
            <Button size="small" icon={on ? "close" : "plus"} aria-label={`${on ? "Remove" : "Add"} ${w.name}`} aria-describedby={`about-${w.id}`} onClick={() => (on ? onRemove : onAdd)(w.id)} />
            <span className="sr-only" id={`about-${w.id}`}>{w.about}</span>
          </li>
        );
      })}
    </ul>
  );
}
