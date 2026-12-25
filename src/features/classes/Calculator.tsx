"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import { average, biggestLeft, expected, finalIfAll, finalWith, neededOn, neededOnAll, ungraded, worth, type Gradebook, type Tries } from "@/core/grades";
import { Button, Field } from "@/ui/parts";
import { Select } from "@/ui/pickers";
import { PercentBox } from "./bits";
import { decimal, inSentence, numberOf } from "./view";
import s from "./classes.module.css";

/** Used when the class has no goal of its own. */
const DEFAULT_GOAL = 80;
/** With bonus marks a final grade can pass 100. */
const MOST_GOAL = 110;
const MOST_TRY = 150;

/** "What do I need on the final?", and sliders to try grades out. Nothing here is ever saved. */
export default function Calculator({ book, tries, onTries }: { book: Gradebook; tries: Tries; onTries: (tries: Tries) => void }) {
  // Until the user types or picks something, these follow the class.
  const [goalText, setGoalText] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const left = ungraded(book);
  const now = average(book);
  const on = left.find((x) => x.assignment.id === target) ?? biggestLeft(book);
  if (!on) return <p className={s.empty}>{now === null ? "Nothing counts towards this class yet." : `Everything is graded. Your final grade is ${decimal(now)}%.`}</p>;

  const typedGoal = goalText ?? decimal(book.goal ?? DEFAULT_GOAL);
  const goal = numberOf(typedGoal);
  const need = goal >= 1 && goal <= MOST_GOAL ? neededOn(book, on.assignment.id, goal, tries) : null;
  const name = inSentence(on.assignment.title);
  const changed = left.some((x) => tries[x.assignment.id] !== undefined);
  const set = (id: string, percent: number) => onTries({ ...tries, [id]: percent });

  let answer: ReactNode = "–";
  let why = `Type a grade from 1 to ${MOST_GOAL}.`;
  if (need?.kind === "need") {
    answer = <>{need.percent}<small>%</small></>;
    why = `on the ${name}, to finish with ${decimal(goal)}%.`;
  } else if (need?.kind === "safe") {
    answer = <>0<small>%</small></>;
    why = `${decimal(goal)}% is safe, whatever you get on the ${name}.`;
  } else if (need) {
    const every = neededOnAll(book, goal);
    answer = <>&gt; 100<small>%</small></>;
    why = every.kind === "need" && left.length > 1
      ? `Not with the ${name} alone. ${every.percent}% on everything left would do it.`
      : `Out of reach now. The most you can finish with is ${decimal(finalIfAll(book, 100) ?? 0)}%.`;
  }
  const basis = changed ? "with the numbers below."
    : now !== null ? "if the rest goes like your work so far."
    : `if everything gets ${decimal(expected(book, on.part))}%. There are no grades to go on yet.`;

  return (
    <>
      <div className={s.ask}>
        <Field label="Final grade %" id="calc-goal">
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={typedGoal} onChange={(e) => setGoalText(e.target.value)} />}
        </Field>
        <Field label="What do I need on" id="calc-target">
          {(p) => <Select id={p.id} value={on.assignment.id} onChange={setTarget} options={left.map((x) => ({ value: x.assignment.id, label: x.assignment.title, hint: `${decimal(worth(book, x.part, x.assignment))}%` }))} />}
        </Field>
      </div>
      <div className={s.answers} aria-live="polite">
        <div><span className={s.label}>You need</span><b>{answer}</b><p>{why}</p></div>
        <div><span className={s.label}>You’d finish with</span><b>{decimal(finalWith(book, tries) ?? 0)}<small>%</small></b><p>{basis}</p></div>
      </div>
      <div className={s.tryRow}>
        <span className={s.help}>Only for trying things out. Your real grades don’t change.</span>
        {need?.kind === "need" && tries[on.assignment.id] !== need.percent && <Button size="small" onClick={() => set(on.assignment.id, need.percent)}>Try {need.percent}%</Button>}
        {changed && <Button size="small" icon="undo" onClick={() => onTries({})}>Reset</Button>}
      </div>
      <div className={s.list} data-scroll="">
        {left.map(({ assignment: a, part }) => {
          const value = tries[a.id] ?? expected(book, part);
          const mark = a.id === on.assignment.id && need?.kind === "need" ? need.percent : null;
          return (
            <div key={a.id} className={s.slider}>
              <span className={s.text}>
                <span className={s.name}><span>{a.title}</span></span>
                <small>{tries[a.id] === undefined ? "expected" : "your number"} · worth {decimal(worth(book, part, a))}%</small>
              </span>
              <span className={s.sliderTrack}>
                <input type="range" min={0} max={100} step={1} aria-label={`What if: ${a.title}`} aria-valuetext={`${decimal(value)}%`} value={Math.min(100, Math.round(value))}
                  style={{ "--at": `${Math.min(100, value)}%` } as CSSProperties} onChange={(e) => set(a.id, Number(e.target.value))} />
                {mark !== null && <i className={s.needed} style={{ left: `calc(9px + (100% - 18px) * ${mark / 100})` }} title={`Needed: ${mark}%`} />}
              </span>
              <PercentBox label={`Grade for ${a.title}, in percent`} value={value} max={MOST_TRY} onValue={(v) => set(a.id, v)} />
            </div>
          );
        })}
      </div>
    </>
  );
}
