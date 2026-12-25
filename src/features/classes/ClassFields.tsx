"use client";
import { useState } from "react";
import type { Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { colorVar } from "@/ui/categories";
import { Field, formStyles } from "@/ui/parts";
import { Select } from "@/ui/pickers";
import { classChoices, countChoices, type ClassChoice } from "./view";

/**
 * The Class and "Counts for" boxes of the New and Edit task forms. They are only there once there are classes, and
 * while Classes is shown in Settings. The form keeps the values either way, so hiding them never loses a task's class.
 */
export default function ClassFields({ idBase, snap, value, parent, errors, onChange }: {
  /** Starts the ids of both fields: "nt" gives "nt-class" and "nt-counts". */
  idBase: string;
  snap: Snapshot;
  value: ClassChoice;
  /** The parent task chosen in the form: a subtask has its parent's class until it gets its own. */
  parent: Task | undefined;
  errors: Record<string, string>;
  onChange: (value: ClassChoice) => void;
}) {
  // An archived class isn't offered, unless the form started with it.
  const [first] = useState(value.classId);
  if (!snap.settings.showClasses || !snap.classes.length) return null;
  return (
    <div className={value.classId ? formStyles.row : undefined}>
      <Field label="Class (optional)" id={`${idBase}-class`} error={errors.classId}>
        {(p) => (
          <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={value.classId} onChange={(classId) => classId !== value.classId && onChange({ classId, countsFor: "" })}
            options={classChoices(snap, parent, first).map(({ color, ...o }) => ({ ...o, color: color && colorVar(color), mark: "class" as const }))} />
        )}
      </Field>
      {value.classId && (
        // Another class has other work, so the box starts afresh.
        <Field key={value.classId} label="Counts for" id={`${idBase}-counts`} error={errors.assignmentId}>
          {(p) => <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={value.countsFor} onChange={(countsFor) => onChange({ ...value, countsFor })} options={countChoices(snap, value.classId)} />}
        </Field>
      )}
    </div>
  );
}
