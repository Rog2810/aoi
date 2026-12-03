"use client";
/**
 * Aoi's own form controls, used instead of the browser's date, time and dropdown controls so they match the design.
 *  - DateInput: a button that opens a month calendar.
 *  - TimeInput: a text box that understands "17:30", "1730" or "5:30pm" and checks the time is real.
 *  - Select: a search box. Typing filters the options; Enter takes the first match (or the one picked with arrows).
 * Panels open in the browser's top layer (the Popover API), so a scrolling form or a dialog never clips them.
 * Use inside <Field>, which gives the label the id `${id}-label`.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { DateKey } from "@/core/model";
import { monthGrid, type WeekStart } from "@/lib/calendar";
import { addDays } from "@/lib/dates";
import { Icon } from "./icons";
import { exactOption, searchOptions, type Option } from "./search";
import { parseTimeText, TIME_HINT } from "./timeText";
import s from "./pickers.module.css";

interface Common {
  id: string;
  invalid?: boolean;
  describedBy?: string;
}

/** Puts a panel under its field (or above it when there is no room below), inside the window. */
function place(anchor: HTMLElement, pop: HTMLElement) {
  const r = anchor.getBoundingClientRect();
  pop.style.minWidth = `${r.width}px`;
  const h = pop.offsetHeight;
  const w = pop.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below < h + 12 && r.top > below ? r.top - h - 4 : r.bottom + 4;
  pop.style.top = `${Math.max(8, Math.min(top, window.innerHeight - h - 8))}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
}

const isOpen = (el: HTMLElement | null) => Boolean(el?.matches(":popover-open"));

/** Keeps an open panel attached to its field while the page or a dialog scrolls or resizes. */
function useFollow(open: boolean, anchor: RefObject<HTMLElement | null>, pop: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const again = () => anchor.current && pop.current && place(anchor.current, pop.current);
    window.addEventListener("resize", again);
    document.addEventListener("scroll", again, true);
    return () => {
      window.removeEventListener("resize", again);
      document.removeEventListener("scroll", again, true);
    };
  }, [open, anchor, pop]);
}

/* ------------------------------------------------------------------ Date */

/** A button + a light-dismiss popover (closes on Esc or an outside click). */
function usePopover() {
  const anchor = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pressedWhileOpen = useRef(false);

  useEffect(() => {
    const p = pop.current;
    if (!p) return;
    const onToggle = (e: Event) => setOpen((e as Event & { newState?: string }).newState === "open");
    p.addEventListener("toggle", onToggle);
    return () => p.removeEventListener("toggle", onToggle);
  }, []);
  useFollow(open, anchor, pop);

  const show = useCallback(() => {
    const p = pop.current;
    const a = anchor.current;
    if (!p || !a || isOpen(p)) return;
    p.showPopover();
    place(a, p);
  }, []);
  const hide = useCallback(() => {
    if (isOpen(pop.current)) pop.current!.hidePopover();
    anchor.current?.focus();
  }, []);

  /** A click on the button while open would close it (outside click) and reopen it; this makes it just close. */
  const triggerEvents = {
    onPointerDown: () => {
      pressedWhileOpen.current = isOpen(pop.current);
    },
    onClick: () => {
      if (pressedWhileOpen.current) {
        pressedWhileOpen.current = false;
        return;
      }
      show();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show();
      }
    },
  };
  return { anchor, pop, open, hide, triggerEvents };
}

const parts = (key: DateKey) => key.split("-").map(Number) as [number, number, number];
const utc = (key: DateKey) => {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d));
};
/** The same day in another month, clamped (Jan 31 + 1 month = Feb 28). */
function addMonths(key: DateKey, n: number): DateKey {
  const [y, m, d] = parts(key);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, days)).padStart(2, "0")}`;
}
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...opts, timeZone: "UTC" });

function Trigger({ id, popId, open, invalid, describedBy, anchor, events, empty, disabled, children }: Common & {
  popId: string; open: boolean; anchor: RefObject<HTMLButtonElement | null>; events: ReturnType<typeof usePopover>["triggerEvents"]; empty: boolean; disabled?: boolean; children: ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      ref={anchor}
      className={s.trigger}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={popId}
      aria-labelledby={`${id}-label ${id}-value`}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      {...events}
    >
      <span id={`${id}-value`} className={`${s.value} ${empty ? s.placeholder : ""}`}>{children}</span>
      <span className={s.chev} aria-hidden="true" />
    </button>
  );
}

export function DateInput({ id, value, onChange, today, weekStart = 1, placeholder = "Choose a date", clearable, disabled, invalid, describedBy }: Common & {
  value: DateKey | ""; onChange: (value: DateKey | "") => void; today: DateKey; weekStart?: WeekStart; placeholder?: string; clearable?: boolean;
  /** Greyed out and can't be opened (the field stays in place, so the layout doesn't move). */
  disabled?: boolean;
}) {
  const p = usePopover();
  const popId = useId();
  const monthId = useId();
  const grid = useRef<HTMLTableElement>(null);
  const [focusKey, setFocusKey] = useState<DateKey>(value || today);
  const focusNext = useRef(false); // move keyboard focus to focusKey after the next render

  useEffect(() => {
    if (!p.open) return;
    setFocusKey(value || today);
    focusNext.current = true;
  }, [p.open]); // eslint-disable-line react-hooks/exhaustive-deps -- only when it opens
  useEffect(() => {
    if (!p.open || !focusNext.current) return;
    focusNext.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-key="${focusKey}"]`)?.focus();
  });

  const [y, m] = parts(focusKey);
  const cells = monthGrid(y, m - 1, weekStart);
  const weeks = Array.from({ length: 6 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const weekdays = Array.from({ length: 7 }, (_, i) => fmt({ weekday: "short" }).format(utc(addDays("2024-01-01", i - (weekStart ? 0 : 1))))); // 2024-01-01 was a Monday

  const pick = (key: DateKey | "") => {
    onChange(key);
    p.hide();
  };
  const onKey = (e: KeyboardEvent) => {
    const dow = (utc(focusKey).getUTCDay() - weekStart + 7) % 7;
    const keys: Record<string, () => DateKey> = {
      ArrowLeft: () => addDays(focusKey, -1),
      ArrowRight: () => addDays(focusKey, 1),
      ArrowUp: () => addDays(focusKey, -7),
      ArrowDown: () => addDays(focusKey, 7),
      Home: () => addDays(focusKey, -dow),
      End: () => addDays(focusKey, 6 - dow),
      PageUp: () => addMonths(focusKey, -1),
      PageDown: () => addMonths(focusKey, 1),
    };
    if (!keys[e.key]) return;
    e.preventDefault();
    focusNext.current = true;
    setFocusKey(keys[e.key]());
  };

  return (
    <>
      <Trigger id={id} popId={popId} open={p.open} invalid={invalid} describedBy={describedBy} anchor={p.anchor} events={p.triggerEvents} empty={!value} disabled={disabled}>
        {value ? fmt({ weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(utc(value)) : placeholder}
      </Trigger>
      <div ref={p.pop} popover="auto" id={popId} className={s.pop} role="dialog" aria-labelledby={monthId}>
        <div className={s.calHead}>
          <button type="button" className={s.navBtn} aria-label="Previous month" onClick={() => setFocusKey((k) => addMonths(k, -1))}><Icon name="left" size={16} /></button>
          <span className={s.month} id={monthId} aria-live="polite">{fmt({ month: "long", year: "numeric" }).format(utc(focusKey))}</span>
          <button type="button" className={s.navBtn} aria-label="Next month" onClick={() => setFocusKey((k) => addMonths(k, 1))}><Icon name="right" size={16} /></button>
        </div>
        <table ref={grid} className={s.grid} role="grid" aria-labelledby={monthId} onKeyDown={onKey}>
          <thead>
            <tr>{weekdays.map((w) => <th key={w} scope="col">{w}</th>)}</tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0].key}>
                {week.map((c) => (
                  <td key={c.key} role="gridcell" aria-selected={c.key === value}>
                    <button
                      type="button"
                      data-key={c.key}
                      tabIndex={c.key === focusKey ? 0 : -1}
                      className={[s.day, !c.inMonth && s.out, c.key === today && s.today].filter(Boolean).join(" ")}
                      aria-current={c.key === today ? "date" : undefined}
                      aria-label={fmt({ dateStyle: "full" }).format(utc(c.key))}
                      onClick={() => pick(c.key)}
                      onFocus={() => setFocusKey(c.key)}
                    >
                      {c.day}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className={s.foot}>
          <button type="button" className={s.footBtn} onClick={() => pick(today)}>Today</button>
          {clearable && value && <button type="button" className={s.footBtn} onClick={() => pick("")}>Clear</button>}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ Time */

/**
 * A typed time. While typing, the raw text is passed up as is; when the box loses focus a valid time is tidied to
 * "HH:mm", and an impossible one reports a message through onValidate (undefined once it's fine again).
 * Forms should also run parseTimeText on submit, in case the box still has focus.
 */
export function TimeInput({ id, value, onChange, onValidate, placeholder = "e.g. 17:30", invalid, describedBy }: Common & {
  value: string; onChange: (value: string) => void; onValidate?: (message: string | undefined) => void; placeholder?: string;
}) {
  const check = () => {
    const t = parseTimeText(value);
    if (t === null) return onValidate?.(TIME_HINT);
    onValidate?.(undefined);
    if (t !== value) onChange(t);
  };
  return (
    <input
      id={id}
      type="text"
      autoComplete="off"
      spellCheck={false}
      className={`${s.text} ${s.mono}`}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={check}
      onKeyDown={(e) => e.key === "Enter" && check()}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
    />
  );
}

/* ------------------------------------------------------------------ Search dropdowns */

/** One row in a search list: an existing option, or "Create “text”" when creating is allowed. */
type Entry = { kind: "option"; option: Option } | { kind: "create"; name: string };

/** A manual popover under a text box: it stays open while the box has focus and closes when told to. */
function useListPopover(input: RefObject<HTMLElement | null>) {
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useFollow(open, input, pop);
  const show = () => {
    const p = pop.current;
    if (!p || !input.current) return;
    if (!isOpen(p)) p.showPopover();
    place(input.current, p);
    setOpen(true);
  };
  const hide = () => {
    if (isOpen(pop.current)) pop.current!.hidePopover();
    setOpen(false);
  };
  return { pop, open, show, hide };
}

/** Builds the rows: matches first, then "Create" when the text is new and creating is allowed. */
function entriesFor(options: Option[], text: string, canCreate: boolean): Entry[] {
  const rows: Entry[] = searchOptions(options, text).map((option) => ({ kind: "option", option }));
  if (canCreate && text.trim() && !exactOption(options, text)) rows.push({ kind: "create", name: text.trim() });
  return rows;
}

/** The list inside a search popover. Mouse presses keep focus in the text box. */
function EntryList({ listId, labelledBy, entries, active, isSelected, onPick, onHover, empty }: {
  listId: string; labelledBy: string; entries: Entry[]; active: number; isSelected: (o: Option) => boolean; onPick: (e: Entry) => void; onHover: (i: number) => void; empty: string;
}) {
  return (
    <ul id={listId} role="listbox" className={s.list} aria-labelledby={labelledBy} data-scroll="">
      {entries.map((e, i) => (
        <li
          key={e.kind === "option" ? e.option.value : "create"}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={e.kind === "option" && isSelected(e.option)}
          data-active={i === active}
          className={`${s.option} ${e.kind === "create" ? s.create : ""}`}
          onMouseDown={(ev) => ev.preventDefault()}
          onClick={() => onPick(e)}
          onMouseMove={() => onHover(i)}
        >
          {e.kind === "create" ? (
            <>
              <Icon name="plus" size={15} />
              <span>Create “{e.name}”</span>
            </>
          ) : (
            <>
              {e.option.color && <span className={s.diamond} style={{ background: e.option.color }} aria-hidden="true" />}
              {e.option.label}
              {e.option.hint && <span className={s.optionHint}>{e.option.hint}</span>}
            </>
          )}
        </li>
      ))}
      {entries.length === 0 && <li className={s.noMatch} role="presentation">{empty}</li>}
    </ul>
  );
}

/** Up/down arrows over a list of `count` rows. */
const moveActive = (key: string, count: number) => (a: number) => (key === "ArrowDown" ? Math.min(count - 1, a + 1) : Math.max(0, a - 1));

/**
 * One choice, as a search box (ARIA combobox). Focus shows every option; typing filters them. Enter takes the
 * highlighted row, which is the first match unless arrows moved it. With onCreate, new text offers
 * "Create “text”". Esc, or leaving the box with text that matches nothing, puts the previous choice back.
 * onCreate makes the item and returns its id (or null if that failed).
 */
export function Select({ id, value, options, onChange, onCreate, placeholder = "Type to search", invalid, describedBy }: Common & {
  value: string; options: Option[]; onChange: (value: string) => void; onCreate?: (name: string) => Promise<string | null>; placeholder?: string;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useListPopover(input);
  const current = options.find((o) => o.value === value);
  const [text, setText] = useState(current?.label ?? "");
  const [typed, setTyped] = useState(false); // the user changed the text since choosing
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!typed) setText(current?.label ?? "");
  }, [current?.label, typed]);

  const entries = typed ? entriesFor(options, text, Boolean(onCreate)) : options.map((option): Entry => ({ kind: "option", option }));
  useEffect(() => {
    if (list.open && input.current && list.pop.current) place(input.current, list.pop.current); // the list changed height
  }, [list.open, entries.length]); // eslint-disable-line react-hooks/exhaustive-deps -- refs are stable
  useEffect(() => {
    if (list.open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [list.open, active, listId]);

  /** Takes a row, or with none puts the previous choice back. */
  const commit = async (e: Entry | undefined) => {
    list.hide();
    setTyped(false);
    if (e?.kind === "option") {
      onChange(e.option.value);
      setText(e.option.label);
    } else if (e?.kind === "create" && onCreate) {
      const newId = await onCreate(e.name);
      if (newId) onChange(newId);
      setText(newId ? e.name : current?.label ?? "");
    } else {
      setText(current?.label ?? "");
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!list.open) return list.show();
      setActive(moveActive(e.key, entries.length));
    } else if (e.key === "Enter") {
      e.preventDefault(); // never submits the form
      if (list.open || typed) void commit(entries[active] ?? entries[0]);
      else list.show();
    } else if (e.key === "Escape" && list.open) {
      e.preventDefault(); // closes the list, not the dialog around it
      void commit(undefined);
    }
  };
  const onBlur = () => {
    if (!list.open && !typed) return;
    const exact = exactOption(options, text);
    void commit(typed ? (exact ? { kind: "option", option: exact } : undefined) : undefined);
  };

  return (
    <div className={s.combo}>
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        className={s.text}
        value={text}
        placeholder={placeholder}
        aria-expanded={list.open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={list.open && entries[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onFocus={(e) => {
          e.currentTarget.select();
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
          list.show();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setTyped(true);
          setActive(0);
          list.show();
        }}
        onClick={() => !list.open && list.show()}
        onKeyDown={onKey}
        onBlur={onBlur}
      />
      <span className={s.chev} aria-hidden="true" />
      <div ref={list.pop} popover="manual" className={s.pop}>
        <EntryList listId={listId} labelledBy={`${id}-label`} entries={entries} active={active} isSelected={(o) => o.value === value} onPick={(e) => void commit(e)} onHover={setActive} empty={onCreate ? "Type a name to create one" : "No matches"} />
      </div>
    </div>
  );
}

/**
 * Several choices (categories, tags): chosen ones show as chips inside the box, and the box searches the rest.
 * Enter adds the highlighted row (the first match unless arrows moved it), or creates the typed name.
 * Backspace in an empty box removes the last chip. `max` stops adding past a limit.
 */
export function MultiSelect({ id, values, options, onChange, onCreate, max, placeholder = "Type to search", invalid, describedBy }: Common & {
  values: string[]; options: Option[]; onChange: (values: string[]) => void; onCreate?: (name: string) => Promise<string | null>; max?: number; placeholder?: string;
}) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useListPopover(box);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const full = max !== undefined && values.length >= max;
  const chosen = values.map((v) => options.find((o) => o.value === v)).filter((o): o is Option => Boolean(o));
  const entries = full ? [] : entriesFor(options.filter((o) => !values.includes(o.value)), text, Boolean(onCreate) && !exactOption(chosen, text));

  useEffect(() => {
    if (list.open && box.current && list.pop.current) place(box.current, list.pop.current);
  }, [list.open, entries.length, values.length]); // eslint-disable-line react-hooks/exhaustive-deps -- refs are stable
  useEffect(() => {
    if (list.open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [list.open, active, listId]);

  const add = async (e: Entry | undefined) => {
    if (!e || full) return;
    const value = e.kind === "option" ? e.option.value : onCreate ? await onCreate(e.name) : null;
    if (value && !values.includes(value)) onChange([...values, value]);
    setText("");
    setActive(0);
  };
  const remove = (value: string) => {
    onChange(values.filter((v) => v !== value));
    input.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!list.open) return list.show();
      setActive(moveActive(e.key, entries.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (text.trim() || list.open) void add(entries[active] ?? entries[0]);
    } else if (e.key === "Escape" && list.open) {
      e.preventDefault();
      setText("");
      list.hide();
    } else if (e.key === "Backspace" && !text && values.length) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div ref={box} className={`${s.multi} ${invalid ? s.multiInvalid : ""}`} onClick={() => input.current?.focus()}>
      {chosen.map((o) => (
        <button key={o.value} type="button" className={s.chip} onClick={(ev) => { ev.stopPropagation(); remove(o.value); }} aria-label={`Remove ${o.label}`}>
          {o.color && <span className={s.diamond} style={{ background: o.color }} aria-hidden="true" />}
          {o.label}
          <Icon name="close" size={12} />
        </button>
      ))}
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        className={s.multiInput}
        value={text}
        placeholder={full ? `Up to ${max}. Remove one to change.` : chosen.length ? "Add another" : placeholder}
        aria-expanded={list.open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={list.open && entries[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onFocus={() => {
          setActive(0);
          list.show();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          list.show();
        }}
        onKeyDown={onKey}
        onBlur={() => {
          setText("");
          list.hide();
        }}
      />
      <div ref={list.pop} popover="manual" className={s.pop}>
        <EntryList
          listId={listId}
          labelledBy={`${id}-label`}
          entries={entries}
          active={active}
          isSelected={() => false}
          onPick={(e) => void add(e)}
          onHover={setActive}
          empty={full ? `You can choose up to ${max}.` : onCreate ? "Type a name to create one" : "No matches"}
        />
      </div>
    </div>
  );
}
