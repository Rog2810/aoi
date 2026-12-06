// src/features/settings/useLabelActions.tsx
"use client";
import { useState, type ReactNode } from "react";
import { deleteLabel, labelUses, mergeLabels, restoreLabel, type LabelKind } from "@/core/commands/labels";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { Button, CatMark, Dialog, formStyles } from "@/ui/parts";
import { KIND_WORDS, sortedLabels, usesText, type Label } from "./view";
import s from "./settings.module.css";

export type Notice = (message: string, tone?: "info" | "error", action?: { label: string; onClick: () => void }) => void;

/**
 * Merge and Delete for labels, shared by the list and the details panel (the same idea as useTaskToggle on the
 * Tasks page). It returns two functions to start an action, and `dialogs`, which the caller renders once.
 *  - Delete: an unused label goes at once, with Undo in the notice. One in use asks first.
 *  - Merge: pick the label it becomes; everything using it moves over.
 */
export function useLabelActions(snap: Snapshot, kind: LabelKind, onNotice: Notice, onGone: (id: ID) => void): {
  askMerge: (label: Label) => void;
  askDelete: (label: Label) => void;
  dialogs: ReactNode;
} {
  const dispatch = useDispatch();
  const [merging, setMerging] = useState<Label | null>(null);
  const [target, setTarget] = useState<ID | null>(null);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const word = KIND_WORDS[kind].one;

  const remove = async (label: Label) => {
    const r = await dispatch(deleteLabel, { kind, id: label.id });
    if (!r.ok) return onNotice(r.error, "error");
    onGone(label.id);
    const used = Object.values(labelUses(snap, kind, label.id)).some((n) => n > 0);
    // Undo only for unused labels: putting a used one back wouldn't put it back on the tasks that had it.
    onNotice(`${label.name} deleted.`, "info", used ? undefined : {
      label: "Undo",
      onClick: () => void dispatch(restoreLabel, { kind, record: label }),
    });
  };

  const askDelete = (label: Label) => {
    const used = Object.values(labelUses(snap, kind, label.id)).some((n) => n > 0);
    if (used) setDeleting(label);
    else void remove(label);
  };

  const merge = async () => {
    if (!merging || !target) return;
    const into = sortedLabels(snap, kind).find((x) => x.id === target);
    const r = await dispatch(mergeLabels, { kind, fromId: merging.id, intoId: target });
    setMerging(null);
    if (!r.ok) return onNotice(r.error, "error");
    onGone(merging.id);
    onNotice(`${merging.name} merged into ${into?.name ?? "it"}.`);
  };

  const others = merging ? sortedLabels(snap, kind).filter((x) => x.id !== merging.id) : [];
  const into = others.find((x) => x.id === target);
  const mergingUses = merging ? usesText(labelUses(snap, kind, merging.id)) : "";
  const mergeHelp = !merging || !into
    ? `Choose the ${word} it becomes.`
    : `${mergingUses === "Not used" ? "Nothing uses it yet" : `${mergingUses} get “${into.name}” instead`}, then “${merging.name}” is deleted. Anything that already has “${into.name}” just loses “${merging.name}”.`;

  const dialogs = (
    <>
      <Dialog open={merging !== null} title={`Merge “${merging?.name ?? ""}” into…`} onClose={() => setMerging(null)}>
        {others.length === 0 ? (
          <p>There is no other {word} to merge it into yet.</p>
        ) : (
          <div className={s.targets} role="group" aria-label={`Merge into`}>
            {others.map((x) => (
              <button key={x.id} type="button" className={s.chip} aria-pressed={x.id === target} onClick={() => setTarget(x.id)}>
                {kind === "category" && <CatMark color={categoryColor([x.id], snap.categories)} />}
                {x.name}
              </button>
            ))}
          </div>
        )}
        <p className={s.help} aria-live="polite">{mergeHelp}</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setMerging(null)}>Cancel</Button>
          <Button variant="primary" disabled={!into} onClick={() => void merge()}>Merge</Button>
        </div>
      </Dialog>

      <Dialog open={deleting !== null} title={`Delete “${deleting?.name ?? ""}”?`} onClose={() => setDeleting(null)}>
        <p>
          Used by {deleting ? usesText(labelUses(snap, kind, deleting.id)).replace(/ · /g, " and ") : ""}. They lose this {word}; nothing else about
          them changes.{kind === "type" ? " Its estimate suggestions go too." : ""} To keep them grouped, merge it into another {word} instead.
        </p>
        <div className={formStyles.actions}>
          <Button onClick={() => setDeleting(null)}>Keep it</Button>
          <Button variant="danger" onClick={async () => { const d = deleting; setDeleting(null); if (d) await remove(d); }}>Delete</Button>
        </div>
      </Dialog>
    </>
  );

  return {
    askMerge: (label) => {
      setTarget(null);
      setMerging(label);
    },
    askDelete,
    dialogs,
  };
}
