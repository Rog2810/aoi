"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { discardDraft, draftPlan, inDraft, keepDraft, startDraft, type DraftPlan } from "@/core/commands/draft";
import { dayOf } from "@/core/day";
import type { DateKey, Draft, Iso } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { dayName, plural, timeOf } from "@/ui/format";
import { Button, Dialog, FieldError, formStyles, type Say } from "@/ui/parts";
import { misfitRows } from "./view";
import s from "./timebox.module.css";

/**
 * The draft this tab already shows. It is forgotten when the page is reloaded or Aoi is closed, so a draft found
 * then is offered (carry on or discard), while moving between Aoi's pages doesn't ask again.
 */
let known: Iso | null = null;

/** "today at 14:20" or "on Tue, Dec 29 at 14:20" */
function startedText(draft: Draft, today: DateKey, dayEnd: number): string {
  const day = dayName(dayOf(new Date(draft.startedAt), dayEnd), today);
  return `${/^(Today|Yesterday)$/.test(day) ? day.toLowerCase() : `on ${day}`} at ${timeOf(draft.startedAt)}`;
}

/**
 * The Timebox's draft schedule: `plan` is the drafted plan to show (null when there is no draft), `change` runs a
 * session command on the draft while there is one, else on the real plan. `bar` and `dialogs` must be rendered.
 */
export function useDraft(snap: Snapshot, now: Date, today: DateKey, say: Say): { plan: DraftPlan | null; change: ReturnType<typeof useDispatch>; start: () => void; bar: ReactNode; dialogs: ReactNode } {
  const dispatch = useDispatch();
  const { draft } = snap;
  const plan = useMemo(() => (snap.draft ? draftPlan({ snap, now, newId: () => "" }) : null), [snap, now]);
  const [asking, setAsking] = useState<"resume" | "keep" | "discard" | null>(() => (draft && draft.startedAt !== known ? "resume" : null));
  // What the Keep dialog lists: the plan at the moment Keep was pressed.
  const [checked, setChecked] = useState<{ plan: DraftPlan; error?: string } | null>(null);
  const latest = useRef(snap);
  latest.current = snap;

  useEffect(() => {
    known = draft?.startedAt ?? null;
    if (!draft) setAsking(null); // kept or discarded, perhaps in another tab
  }, [draft?.startedAt]);

  const change = useCallback<ReturnType<typeof useDispatch>>((command, args) => dispatch(latest.current.draft ? inDraft(command) : command, args), [dispatch]);

  const start = async () => {
    const r = await dispatch(startDraft, undefined);
    if (!r.ok) say(r.error, "error");
  };

  /** The draft right now. The page's own clock can be half a minute behind. */
  const fresh = () => draftPlan({ snap: latest.current, now: new Date(), newId: () => "" });

  const keep = async (p: DraftPlan) => {
    const r = await dispatch(keepDraft, { told: p.misfits.map((m) => m.session.id) });
    if (r.ok) {
      setAsking(null);
      return say(p.changed.size ? `Draft kept. ${plural(p.changed.size, "session")} changed.` : "Draft closed. Your plan is the same as before.");
    }
    if (!latest.current.draft) return say(r.error, "error");
    setChecked({ plan: fresh(), error: r.error });
    setAsking("keep");
  };
  const pressKeep = () => {
    const p = fresh();
    if (!p.misfits.length && !p.outdated) return void keep(p);
    setChecked({ plan: p });
    setAsking("keep");
  };

  const discard = async () => {
    const r = await dispatch(discardDraft, undefined);
    setAsking(null);
    say(r.ok ? "Draft discarded. Your real plan is as it was." : r.error, r.ok ? "info" : "error");
  };
  const pressDiscard = () => {
    const p = fresh();
    if (p.changed.size || p.misfits.length) setAsking("discard");
    else void discard();
  };

  const count = plan?.changed.size ?? 0;
  const bar = plan && (
    <section className={s.draftBar} data-guide="timebox-draft" aria-label="Draft schedule">
      <span className={s.draftPlate} aria-hidden="true">Draft</span>
      <p className={s.draftText} role="status">
        <b>{count ? `${plural(count, "session")} changed` : "No changes yet"}</b>
        <span>Your real plan stays as it is until you keep this. Dashed sessions are the ones you changed.</span>
      </p>
      <div className={s.draftActions}>
        {plan.misfits.length > 0 && <Button variant="attention" icon="alert" onClick={pressKeep}>{plan.misfits.length} {plan.misfits.length === 1 ? "doesn’t" : "don’t"} fit</Button>}
        <Button variant="primary" icon="check" onClick={pressKeep}>Keep draft</Button>
        <Button variant="danger" onClick={pressDiscard}>Discard</Button>
      </div>
    </section>
  );

  const rows = checked ? misfitRows(checked.plan, today) : [];
  const waiting = rows.filter((r) => r.waits);
  const lost = rows.filter((r) => !r.waits);
  const list = (items: typeof rows) => (
    <ul className={s.misfits}>
      {items.map((r) => <li key={r.id}><b>{r.name}, {r.when}</b><span>{r.problem}</span></li>)}
    </ul>
  );
  const dialogs = (
    <>
      <Dialog open={asking === "resume" && Boolean(draft)} title="Carry on with your draft?" onClose={() => setAsking(null)}>
        <p>{draft && `You started a draft schedule ${startedText(draft, today, snap.settings.dayEndMinute)}. ${count ? `The ${count === 1 ? "session" : plural(count, "session")} you changed ${count === 1 ? "is" : "are"} still here.` : "It has no changes yet."}`} Your real plan hasn’t changed.</p>
        <div className={formStyles.actions}>
          <Button variant="primary" onClick={() => setAsking(null)}>Carry on</Button>
          <Button variant="danger" onClick={pressDiscard}>Discard</Button>
        </div>
      </Dialog>

      <Dialog open={asking === "keep" && Boolean(draft)} title="Keep this draft?" onClose={() => setAsking(null)}>
        {checked && (
          <>
            <p>{checked.plan.changed.size ? `${plural(checked.plan.changed.size, "session")} will change in your real plan.` : "Nothing will change in your real plan."}</p>
            {waiting.length > 0 && <><p>{waiting.length === 1 ? "This one no longer fits, so it goes" : "These no longer fit, so they go"} to Unscheduled:</p>{list(waiting)}</>}
            {lost.length > 0 && <><p>{lost.length === 1 ? "This one no longer fits and is left out:" : "These no longer fit and are left out:"}</p>{list(lost)}</>}
            {checked.plan.outdated > 0 && <p>{plural(checked.plan.outdated, "session")} you drafted {checked.plan.outdated === 1 ? "stays as it is" : "stay as they are"}, because you’ve worked on, closed or deleted {checked.plan.outdated === 1 ? "it" : "them"} since.</p>}
            {checked.error && <FieldError>{checked.error}</FieldError>}
            <div className={formStyles.actions}>
              <Button onClick={() => setAsking(null)}>Back to draft</Button>
              <Button variant="primary" icon="check" onClick={() => void keep(checked.plan)}>Keep draft</Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={asking === "discard" && Boolean(draft)} title="Discard this draft?" onClose={() => setAsking(null)}>
        <p>Everything you changed in it is lost{count ? ` (${plural(count, "session")})` : ""}. Your real plan stays exactly as it is. This can’t be undone.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setAsking(null)}>Back to draft</Button>
          <Button variant="danger" onClick={() => void discard()}>Discard</Button>
        </div>
      </Dialog>
    </>
  );

  return { plan, change, start: () => void start(), bar, dialogs };
}
