"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LAYOUT_NAME_MAX, renameLayout } from "@/core/commands/layouts";
import { COLS, readingOrder, ROWS, type Box, type Side } from "@/core/layout";
import type { Layout } from "@/core/model";
import type { WidgetProps } from "@/features/home/useDashboard";
import { widgetById } from "@/features/home/widgets";
import { useDispatch } from "@/store/react";
import { Button, formStyles } from "@/ui/parts";
import Catalogue from "./Catalogue";
import { useArrange } from "./useArrange";
import s from "./layouts.module.css";

/** The edges and corners that can be pulled. Corners come last, so they sit on top of the edges. */
const HANDLES: Side[][] = [["left"], ["right"], ["top"], ["bottom"], ["left", "top"], ["right", "top"], ["left", "bottom"], ["right", "bottom"]];

/** Below this width widgets stack in one column, so there is nothing to drag or resize (same as layouts.module.css). */
const NARROW = "(max-width: 900px)";
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(NARROW);
    const read = () => setNarrow(m.matches);
    read();
    m.addEventListener("change", read);
    return () => m.removeEventListener("change", read);
  }, []);
  return narrow;
}

/**
 * While editing, the page is laid out at the exact size it has when finished, then drawn smaller to fit under the
 * widget list. So every widget looks just as it will afterwards: same shape, same wrapping, same things cut off.
 */
function useFit(on: boolean) {
  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ height: number; scale: number } | null>(null);
  useLayoutEffect(() => {
    const [outer, inner] = [page.current, stage.current];
    if (!on || !outer || !inner) return setFit(null);
    const read = () => {
      // The finished page fills everything under the toolbar, where the widget list is now.
      const bar = outer.firstElementChild as HTMLElement;
      const height = outer.clientHeight - bar.offsetHeight - parseFloat(getComputedStyle(outer).rowGap);
      // The grid reaches half a gap past the page on every side (see .canvas).
      const gap = parseFloat(getComputedStyle(inner).rowGap);
      if (height > 0) setFit({ height, scale: inner.clientHeight / (height + gap) });
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(outer);
    watch.observe(inner);
    return () => watch.disconnect();
  }, [on]);
  return { page, stage, fit };
}

const cells = (b: Box) => ({ "--x": b.x, "--y": b.y, "--w": b.w, "--h": b.h }) as CSSProperties;

/**
 * One layout: its widgets on the grid, live. While editing, the catalogue sits above the page, and each widget is
 * covered by a handle that moves it, with edges to resize it. They only show under the pointer or with the keyboard,
 * so the page looks like the finished one. `bar` is the toolbar shown when not editing.
 */
export default function LayoutView({ layout, props, editing, bar, onEdit, onDone, onDelete, onError, asHome }: {
  layout: Layout;
  props: WidgetProps;
  editing: boolean;
  bar: (edit: () => void) => ReactNode;
  onEdit: () => void;
  onDone: () => void;
  onDelete: () => void;
  onError: (message: string) => void;
  /** Shown in place of Home, where there are no tabs. */
  asHome?: boolean;
}) {
  const a = useArrange(layout, editing, onError);
  const narrow = useNarrow();
  const { page, stage, fit } = useFit(editing && !narrow);
  const [about, setAbout] = useState<string>();
  const { drag, list } = a;
  const edit = () => {
    a.begin();
    onEdit();
  };

  // Widgets are in reading order for the Tab key. While editing the order stays put, because moving an element in the
  // page would interrupt its animation.
  const order = useRef<string[]>([]);
  const shown = drag?.next ?? list;
  // A new widget being dragged in is drawn where it would land, so it's clear what it will look like there.
  const ids = (drag?.kind === "new" ? shown : list).map((p) => p.widget);
  order.current = editing ? [...order.current.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.current.includes(id))] : [...list].sort(readingOrder).map((p) => p.widget);

  const landing = drag && drag.kind !== "resize" ? drag.next?.find((p) => p.widget === drag.widget) : undefined;

  return (
    <div className={s.page} ref={page}>
      {editing ? (
        <div className={s.bar}>
          <NameField layout={layout} onError={onError} />
          <Button variant="danger" onClick={onDelete}>Delete</Button>
          <span className={s.hint} data-surface="page">{narrow ? "Use a wider window to move and resize widgets." : about ?? "Drag a widget to move it, or its edges to resize it."}</span>
          <span className={s.space} />
          <Button icon="undo" disabled={!a.canUndo} onClick={a.undo}>Undo</Button>
          <Button variant="primary" icon="check" onClick={onDone}>Done</Button>
        </div>
      ) : bar(edit)}

      {editing && <Catalogue placed={list.map((p) => p.widget)} showClasses={props.snap.settings.showClasses} onAdd={a.add} onRemove={a.remove} onAbout={setAbout} onDragStart={narrow ? undefined : (e, id) => a.start(e, "new", id)} />}
      <div className={s.body} ref={stage} data-editing={editing || undefined} data-dragging={drag ? "" : undefined}>
        <div
          ref={a.canvas}
          className={s.canvas}
          id="layouts-panel"
          role={editing ? "group" : asHome ? undefined : "tabpanel"}
          aria-label={editing ? `${layout.name}, editing` : undefined}
          aria-labelledby={editing || asHome ? undefined : `layouts-tab-${layout.id}`}
          tabIndex={-1}
          data-guide="layouts-page"
          style={{ "--cols": COLS, "--rows": ROWS, ...(fit && { "--full": `${fit.height}px`, "--scale": fit.scale }) } as CSSProperties}
        >
          {editing && <div className={s.dots} data-surface="page" aria-hidden="true" />}
          {order.current.map((id) => {
            const w = widgetById(id);
            const held = drag?.kind === "move" && drag.widget === id;
            const p = (held ? list : shown).find((x) => x.widget === id);
            if (!w || !p) return null;
            return (
              <div
                key={id}
                className={[s.frame, held && s.held, held && !drag.next && s.bad].filter(Boolean).join(" ")}
                style={{ ...cells(p), ...(held ? { transform: `translate(${drag.dx / (fit?.scale ?? 1)}px, ${drag.dy / (fit?.scale ?? 1)}px)` } : {}) }}
              >
                <div className={s.content} inert={editing}>{w.render(props)}</div>
                {editing && (
                  <div className={s.cover}>
                    {!narrow && (
                      <button type="button" className={s.mover} aria-label={`Move ${w.name}`} aria-describedby="layouts-keys" onPointerDown={(e) => a.start(e, "move", id)} onKeyDown={(e) => a.onKey(e, id)} />
                    )}
                    {!narrow && HANDLES.map((sides) => <span key={sides.join()} className={s.handle} data-sides={sides.join(" ")} aria-hidden="true" onPointerDown={(e) => a.start(e, "resize", id, sides)} />)}
                    <Button size="small" icon="close" className={s.remove} aria-label={`Remove ${w.name}`} onClick={() => a.remove(id)} />
                  </div>
                )}
              </div>
            );
          })}
          {landing && <div className={s.landing} style={cells(landing)} aria-hidden="true" />}
          {list.length === 0 && !landing && (
            <div className={s.empty} data-surface="page">
              {editing ? <p>{narrow ? "Add a widget from the list above." : "Drag a widget here from the list, or press Add."}</p> : <><p>Nothing on this layout yet.</p><Button onClick={edit}>Add widgets</Button></>}
            </div>
          )}
        </div>
      </div>

      {editing && <p className="sr-only" id="layouts-keys">Arrow keys move it, Shift and arrow keys change its size, Delete removes it.</p>}
      <p className="sr-only" role="status">{editing ? a.said : ""}</p>
      {drag?.kind === "new" && <div className={`${s.pointer} ${drag.over && !drag.next ? s.pointerBad : ""}`} style={{ left: drag.x, top: drag.y }} aria-hidden="true">{widgetById(drag.widget)?.name}</div>}
    </div>
  );
}

/** The layout's name while editing. Saves when you leave the box or press Enter; a name that can't be used goes back. */
function NameField({ layout, onError }: { layout: Layout; onError: (message: string) => void }) {
  const dispatch = useDispatch();
  const [name, setName] = useState(layout.name);
  const save = async () => {
    if (name.trim() === layout.name) return setName(layout.name);
    const r = await dispatch(renameLayout, { id: layout.id, name });
    if (r.ok) return setName(name.trim());
    setName(layout.name);
    onError(r.error);
  };
  return (
    <input
      className={`${formStyles.input} ${s.name}`}
      aria-label="Layout name"
      value={name}
      maxLength={LAYOUT_NAME_MAX}
      autoComplete="off"
      onChange={(e) => setName(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
