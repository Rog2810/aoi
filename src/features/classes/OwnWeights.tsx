"use client";
import { evenShare } from "@/core/grades";
import { Button } from "@/ui/parts";
import { decimal, numberOf, ownWeightsNote } from "./view";
import s from "./classes.module.css";

interface Props {
  id: string;
  /** The part, as typed so far. */
  name: string;
  weight: number;
  dropLowest: number;
  /** Its assignments, with the weights typed for them. An empty one shares what is left. */
  slots: { key: string; title: string }[];
  own: Record<string, string>;
  onChange: (own: Record<string, string>) => void;
}

/** Under a part in the class form: a weight for each of its assignments, for when they aren't all worth the same. */
export default function OwnWeights({ id, name, weight, dropLowest, slots, own, onChange }: Props) {
  const typed = slots.map((x) => own[x.key] ?? "").filter((t) => t.trim() !== "").map(numberOf);
  const share = evenShare(weight, slots.length, dropLowest, typed);
  return (
    <div className={s.own} id={id} role="group" aria-label={`${name}: weight of each one`}>
      <div className={s.ownGrid}>
        {slots.map((x) => (
          <label key={x.key}>
            <span title={x.title}>{x.title}</span>
            <span className={s.percentBox}>
              <input className={s.input} inputMode="decimal" autoComplete="off" aria-label={`${x.title}: weight in percent`} placeholder={share === null ? "" : decimal(share)}
                value={own[x.key] ?? ""} onChange={(e) => onChange({ ...own, [x.key]: e.target.value })} />
              <span aria-hidden="true">%</span>
            </span>
          </label>
        ))}
      </div>
      <div className={s.ownFoot}>
        <span role="status">{ownWeightsNote(weight, slots.length, dropLowest, typed)}</span>
        {typed.length > 0 && <Button size="small" icon="undo" onClick={() => onChange({})}>Make even</Button>}
      </div>
    </div>
  );
}
