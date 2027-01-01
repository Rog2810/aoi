"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Icon, type IconName } from "./icons";
import { EXIT_MS, LEAVING } from "./useExit";
import s from "./ui.module.css";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "plain" | "primary" | "attention" | "danger"; size?: "normal" | "small"; icon?: IconName };

/** Buttons wipe a dark fill in from the left on hover. Give icon-only buttons an aria-label. */
export function Button({ variant = "plain", size = "normal", icon, className, children, type = "button", ...rest }: ButtonProps) {
  const iconOnly = icon && !children;
  return (
    <button type={type} className={cx(s.btn, variant === "primary" && s.primary, variant === "attention" && s.attention, variant === "danger" && s.danger, size === "small" && s.small, iconOnly && s.icon, className)} {...rest}>
      {icon && <Icon name={icon} size={size === "small" ? 15 : 18} />}
      {children}
    </button>
  );
}

/** The widget plate: tick, title, count, hairline, then any actions on the right. */
export function Panel({ title, href, id, count, actions, decor, delay, className, style, guide, children }: {
  title: string; id: string; count?: ReactNode; actions?: ReactNode;
  /** Makes the title a link to the page this widget belongs to. */
  href?: string;
  decor?: boolean; delay?: number; className?: string; style?: CSSProperties;
  /** Marks the panel as a stop of the page's ⓘ guide (see guide.tsx). */
  guide?: string;
  children: ReactNode;
}) {
  return (
    <section className={cx(s.panel, className)} aria-labelledby={id} data-guide={guide} style={{ ...style, ...(delay ? ({ "--delay": `${delay}ms` } as CSSProperties) : {}) }}>
      <div className={s.head}>
        <span className={s.tick} aria-hidden="true" />
        <h2 className={s.title} id={id}>{href ? <Link href={href} className={s.titleLink}>{title}</Link> : title}</h2>
        {count !== undefined && <span className={s.count}>{count}</span>}
        <span className={s.rule} aria-hidden="true" />
        {actions}
      </div>
      {children}
      {decor && <span className={s.decor} aria-hidden="true" />}
    </section>
  );
}

export function Divider({ label, right }: { label: string; right?: ReactNode }) {
  return (
    <div className={s.divider}>
      <span className={s.chip}>{label}</span>
      <span className={s.rule} aria-hidden="true" />
      {right}
    </div>
  );
}

export const Tag = ({ children, soft }: { children: ReactNode; soft?: boolean }) => <span className={cx(s.tag, soft && s.tagSoft)}>{children}</span>;
export const Label = ({ children }: { children: ReactNode }) => <span className={s.label}>{children}</span>;
export const CatMark = ({ color }: { color: string }) => <span className={s.catMark} style={{ background: color }} aria-hidden="true" />;

/** "Remaining | 9", "Due | Today" or "Overdue | 3" (red). */
export function RemainingBadge({ label, value, late }: { label: string; value: string; late?: boolean }) {
  return (
    <span className={cx(s.rem, late && s.remLate)}>
      <span className={s.remLabel}>{label}</span>
      <span className={s.remValue}>{value}</span>
    </span>
  );
}

/**
 * Side panel that fades in from the right while the page stays usable. Focus moves to its title when it opens.
 * Esc inside it, the close button, or a press anywhere outside it closes it: it fades out, then calls onClose.
 * Presses inside a dialog or picker opened from the panel (top layer), or on a notice's Undo, don't count as outside.
 * It is drawn into <body> (a portal), so a widget's clipping or animation can never shrink it into the widget.
 */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  const head = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLElement>(null);
  const [leaving, setLeaving] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  const timer = useRef<number | undefined>(undefined);
  const requestClose = useRef(() => {
    if (timer.current !== undefined) return;
    setLeaving(true);
    timer.current = window.setTimeout(() => close.current(), EXIT_MS);
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => head.current?.focus(), [title]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || box.current?.contains(t) || t.closest("dialog, [popover], [data-toast]")) return;
      requestClose.current();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  if (!host) return null;
  return createPortal(
    <aside ref={box} className={cx(s.side, leaving && LEAVING)} aria-labelledby={id} data-scroll=""
      // Esc in a dialog opened from the panel closes only that dialog.
      onKeyDown={(e) => e.key === "Escape" && !(e.target as Element).closest("dialog") && requestClose.current()}>
      <div className={s.sideHead}>
        <h2 className={s.plate} id={id} ref={head} tabIndex={-1}>{title}</h2>
        <Button icon="close" aria-label="Close details" onClick={() => requestClose.current()} />
      </div>
      {children}
    </aside>,
    host,
  );
}

/**
 * Native dialog: the browser traps focus, closes on Esc and returns focus to the button that opened it.
 * A click on the dimmed backdrop closes it too (only when the press also started there, so dragging a text
 * selection out of a field doesn't close it).
 * It starts on the field marked autoFocus, or on Close if there is none.
 */
export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);
  const id = useId();
  // Its contents are added once it is open and removed once it has closed: a field in a closed dialog can't take focus.
  const [shown, setShown] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // While it fades out, keep showing what it showed last (the caller may already have cleared its state).
  const last = useRef(children);
  if (open) last.current = children;
  const openRef = useRef(open);
  openRef.current = open;
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      setLeaving(false);
      if (!d.open) d.showModal();
      setShown(true);
      return;
    }
    if (!d.open) return;
    setLeaving(true);
    const t = window.setTimeout(() => {
      d.close();
      setLeaving(false);
      setShown(false);
    }, EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={cx(s.dialog, leaving && LEAVING)}
      aria-labelledby={id}
      // If the browser closes it by itself (it may on a repeated Esc), tell the caller so the two stay in step.
      onClose={() => openRef.current && onClose()}
      // Esc: don't let the browser close it at once; ask the caller, and it fades out from there.
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
    >
      {shown && (
        <div className={s.dialogBody} data-scroll="">
          <div className={s.sideHead}>
            <h2 className={s.plate} id={id}>{title}</h2>
            <Button icon="close" aria-label="Close" onClick={onClose} autoFocus />
          </div>
          {open ? children : last.current}
        </div>
      )}
    </dialog>
  );
}

/** A labelled field with its error message linked for screen readers. */
export function Field({ label, error, children, id }: { label: string; error?: string; id: string; children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string; className: string }) => ReactNode }) {
  return (
    <div className={s.field}>
      {/* The label id lets custom pickers (ui/pickers.tsx) name their button "label + current value". */}
      <label className={s.fieldLabel} htmlFor={id} id={`${id}-label`}>{label}</label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": error ? `${id}-err` : undefined, className: s.input })}
      {error && <FieldError id={`${id}-err`}>{error}</FieldError>}
    </div>
  );
}

export const FieldError = ({ id, children }: { id?: string; children: ReactNode }) => (
  <div id={id} className={s.error} role="alert"><Icon name="alert" size={15} />{children}</div>
);

export const formStyles = { form: s.form, row: s.row, actions: s.actions, input: s.input };

/**
 * Tabs: the active one fills dark from the bottom. Left/Right arrows move between them (roving tabindex).
 * The caller renders the panel with id `${idBase}-panel` and aria-labelledby `${idBase}-tab-${value}`.
 */
export function Tabs<T extends string>({ idBase, label, tabs, value, onChange }: {
  idBase: string; label: string; tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void;
}) {
  const move = (i: number) => {
    const next = tabs[(i + tabs.length) % tabs.length];
    onChange(next.id);
    document.getElementById(`${idBase}-tab-${next.id}`)?.focus();
  };
  return (
    <div className={s.tabs} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          id={`${idBase}-tab-${t.id}`}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          aria-controls={`${idBase}-panel`}
          tabIndex={t.id === value ? 0 : -1}
          className={cx(s.tab, t.id === value && s.tabOn)}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") move(i + 1);
            if (e.key === "ArrowLeft") move(i - 1);
          }}
        >
          {t.label}
          {t.count !== undefined && <b>{t.count}</b>}
        </button>
      ))}
    </div>
  );
}

export interface ToastAction { label: string; onClick: () => void }
/** Shows a notice. A new one replaces the one on screen. */
export type Say = (message: string, tone?: "info" | "error", action?: ToastAction) => void;

/** A page's notices: call `say` (it never changes) to show one, and render `toast`. */
export function useToast(): { say: Say; toast: ReactNode } {
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error"; action?: ToastAction } | null>(null);
  const say: Say = useCallback((message, tone = "info", action) => setNotice({ message, tone, action }), []);
  const clear = useCallback(() => setNotice(null), []);
  return { say, toast: notice && <Toast message={notice.message} tone={notice.tone} action={notice.action} onDone={clear} /> };
}

/**
 * A short notice at the bottom of the screen that disappears by itself. Errors use the red tone.
 * With `action` it gets a small button (like Undo) and stays up a little longer.
 * It is drawn into <body> (a portal), so one shown by a widget isn't clipped to the widget.
 */
export function Toast({ message, tone = "info", action, onDone }: { message: string; tone?: "info" | "error"; action?: ToastAction; onDone: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onDone, tone === "error" || action ? 5000 : 2800);
    return () => window.clearTimeout(id);
  }, [message, tone, action, onDone]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div data-toast="" className={cx(s.toast, tone === "error" && s.toastError)} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" && <Icon name="alert" size={16} />}
      {message}
      {action && (
        <button type="button" className={s.toastAction} onClick={() => { action.onClick(); onDone(); }}>{action.label}</button>
      )}
    </div>,
    document.body,
  );
}
