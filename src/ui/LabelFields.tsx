"use client";
import type { Command } from "@/core/command";
import { createCategory, createTag, type NewLabel } from "@/core/commands/labels";
import { LIMITS } from "@/core/commands/tasks";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { colorVar } from "./categories";
import { Field } from "./parts";
import { MultiSelect } from "./pickers";

/** Makes a category, tag or type from typed text; returns its id so the field can select it. */
export function useLabelCreator(onError: (message: string) => void) {
  const dispatch = useDispatch();
  return (command: Command<NewLabel>) => async (name: string): Promise<ID | null> => {
    const id = crypto.randomUUID();
    const r = await dispatch(command, { id, name });
    if (r.ok) return id;
    onError(r.error);
    return null;
  };
}

/** The Categories and Tags fields, the same in every form that has them. New ones can be created by typing. */
export function LabelFields({ idBase, snap, value, onChange, errors, tagExample, onError }: {
  /** Starts the ids of both fields: "nt" gives "nt-cats" and "nt-tags". */
  idBase: string;
  snap: Snapshot;
  value: { categoryIds: ID[]; tagIds: ID[] };
  onChange: (field: "categoryIds" | "tagIds", ids: ID[]) => void;
  errors: Record<string, string>;
  tagExample: string;
  /** A new category or tag couldn't be created. */
  onError: (message: string) => void;
}) {
  const creator = useLabelCreator(onError);
  return (
    <>
      <Field label={`Categories (up to ${LIMITS.categories})`} id={`${idBase}-cats`} error={errors.categoryIds}>
        {(p) => (
          <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={value.categoryIds} onChange={(v) => onChange("categoryIds", v)} max={LIMITS.categories}
            onCreate={creator(createCategory)} placeholder="School, Work…" options={snap.categories.map((c) => ({ value: c.id, label: c.name, color: colorVar(c.color) }))} />
        )}
      </Field>
      <Field label="Tags" id={`${idBase}-tags`} error={errors.tagIds}>
        {(p) => (
          <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={value.tagIds} onChange={(v) => onChange("tagIds", v)}
            onCreate={creator(createTag)} placeholder={tagExample} options={snap.tags.map((t) => ({ value: t.id, label: t.name }))} />
        )}
      </Field>
    </>
  );
}
