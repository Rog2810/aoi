"use client";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import s from "./ui.module.css";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "plain" | "primary" | "attention"; size?: "normal" | "small"; icon?: IconName };

/** Buttons wipe a dark fill in from the left on hover. Give icon-only buttons an aria-label. */
export function Button({ variant = "plain", size = "normal", icon, className, children, type = "button", ...rest }: ButtonProps) {
  const iconOnly = icon && !children;
  return (
    <button type={type} className={cx(s.btn, variant === "primary" && s.primary, variant === "attention" && s.attention, size === "small" && s.small, iconOnly && s.icon, className)} {...rest}>
      {icon && <Icon name={icon} size={size === "small" ? 15 : 18} />}
      {children}
    </button>
  );
}

/** The widget plate: tick, title, count, hairline and a small code label on the right. */
export function Panel({ title, id, count, code, actions, decor, delay, className, style, children }: {
  title: string; id: string; count?: ReactNode; code?: string; actions?: ReactNode; decor?: boolean; delay?: number; className?: string; style?: CSSProperties; children: ReactNode;
}) {
  return (
    <section className={cx(s.panel, className)} aria-labelledby={id} style={{ ...style, ...(delay ? ({ "--delay": `${delay}ms` } as CSSProperties) : {}) }}>
      <div className={s.head}>
        <span className={s.tick} aria-hidden="true" />
        <h2 className={s.title} id={id}>{title}</h2>
        {count !== undefined && <span className={s.count}>{count}</span>}
        <span className={s.rule} aria-hidden="true" />
        {actions}
        {code && <span className={s.code} aria-hidden="true">{code}</span>}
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

/** The COMPLETED stamp, laid over a finished row. Decorative: the row says "completed" to screen readers itself. */
export const Stamp = () => (
  <span className={s.stamp} aria-hidden="true">
    <span>COMPLETED</span>
  </span>
);

/**
 * Side panel that fades in from the right while the page stays usable. Focus moves to its title when it opens,
 * and Esc inside it closes it.
 */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), [title]);
  return (
    <aside className={s.side} aria-labelledby={id} data-scroll="" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className={s.sideHead}>
        <h2 className={s.plate} id={id} ref={head} tabIndex={-1}>{title}</h2>
        <Button icon="close" aria-label="Close details" onClick={onClose} />
      </div>
      {children}
    </aside>
  );
}

/** Native dialog: the browser traps focus, closes on Esc and returns focus to the button that opened it. */
export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby={id} onClose={onClose}>
      {open && (
        <div className={s.dialogBody} data-scroll="">
          <div className={s.sideHead}>
            <h2 className={s.plate} id={id}>{title}</h2>
            <Button icon="close" aria-label="Close" onClick={onClose} />
          </div>
          {children}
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

/** Toggle chips for picking categories or tags (checkboxes underneath). */
export function Choices({ legend, options, value, onChange, error, id }: {
  legend: string; id: string; options: { id: string; name: string; color?: string }[]; value: string[]; onChange: (next: string[]) => void; error?: string;
}) {
  return (
    <fieldset className={s.fieldset} aria-describedby={error ? `${id}-err` : undefined}>
      <legend className={s.fieldLabel}>{legend}</legend>
      <div className={s.choices}>
        {options.map((o) => (
          <label key={o.id} className={s.choice}>
            <input type="checkbox" checked={value.includes(o.id)} onChange={() => onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])} />
            <span>{o.color && <CatMark color={o.color} />}{o.name}</span>
          </label>
        ))}
      </div>
      {error && <FieldError id={`${id}-err`}>{error}</FieldError>}
    </fieldset>
  );
}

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

/** A short notice at the bottom of the screen that disappears by itself. Errors use the red tone. */
export function Toast({ message, tone = "info", onDone }: { message: string; tone?: "info" | "error"; onDone: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onDone, tone === "error" ? 4500 : 2800);
    return () => window.clearTimeout(id);
  }, [message, tone, onDone]);
  return (
    <div className={cx(s.toast, tone === "error" && s.toastError)} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" && <Icon name="alert" size={16} />}
      {message}
    </div>
  );
}
