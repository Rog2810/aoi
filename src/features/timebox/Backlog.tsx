"use client";
import Link from "next/link";
import { memo, type PointerEvent as ReactPointerEvent } from "react";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { dayName, duration, plural } from "@/ui/format";
import { Button, CatMark, Panel, Tabs } from "@/ui/parts";
import { archivedProjects, projectCards, range, scheduledDays, waitingGroups, type Dragged } from "./view";
import s from "./timebox.module.css";

export type BacklogTab = "unscheduled" | "scheduled" | "projects";

interface Props {
  snap: Snapshot;
  today: DateKey;
  tab: BacklogTab;
  onTab: (t: BacklogTab) => void;
  /** The session currently being dragged, shown faded in the list. */
  draggingId: ID | null;
  onDragStart: (e: ReactPointerEvent<HTMLElement>, what: Dragged, label: string) => void;
  onSchedule: (what: Dragged, title: string) => void;
  onShow: (date: DateKey, sessionId: ID, start: number) => void;
  /** Opens the New session form, for a given task or with none chosen (""). */
  onNewSession: (taskId: ID | "") => void;
  onDeleteSession: (sessionId: ID) => void;
  /** Opens the form to edit a project. New ones are created on the Tasks page. */
  onEditProject: (projectId: ID) => void;
  onRestoreProject: (projectId: ID) => void;
  /** A placed session is being dragged over the backlog: releasing it here unschedules it. */
  unscheduleHint: boolean;
  /** Drafted sessions that no longer fit, with where the draft had them ("Tomorrow 14:00"). Only while drafting. */
  misfits?: ReadonlyMap<ID, string>;
}

/**
 * One panel, three tabs: sessions without a slot, sessions placed from today on (by day), and projects.
 * Memoized, because the page redraws on every mouse movement of a drag: its callbacks have to stay the same.
 */
export default memo(function Backlog({ snap, today, tab, onTab, draggingId, onDragStart, onSchedule, onShow, onNewSession, onDeleteSession, onEditProject, onRestoreProject, unscheduleHint, misfits }: Props) {
  const waiting = waitingGroups(snap, today);
  const scheduled = scheduledDays(snap, today);
  const projects = projectCards(snap, today);
  const archived = archivedProjects(snap);
  const waitingCount = waiting.reduce((n, g) => n + g.rows.length, 0);
  const scheduledCount = scheduled.reduce((n, d) => n + d.rows.length, 0);

  return (
    <Panel title="Backlog" id="backlog-h" guide="timebox-backlog" className={s.fill} actions={<Button size="small" icon="plus" onClick={() => onNewSession("")}>New session</Button>}>
      <div data-guide="timebox-tabs">
        <Tabs
          idBase="backlog"
          label="Backlog lists"
          value={tab}
          onChange={onTab}
          tabs={[
            { id: "unscheduled", label: "Unscheduled", count: waitingCount },
            { id: "scheduled", label: "Scheduled", count: scheduledCount },
            { id: "projects", label: "Projects", count: projects.length },
          ]}
        />
      </div>
      <div className={s.list} id="backlog-panel" role="tabpanel" aria-labelledby={`backlog-tab-${tab}`} data-scroll="">
        {tab === "unscheduled" &&
          (waiting.length === 0 ? (
            <p className={s.empty}>Every open session has a slot.</p>
          ) : (
            waiting.map((g) => (
              <article key={g.task.id} className={s.card} aria-label={g.task.title}>
                <div className={s.cardTitle}>
                  <CatMark color={g.owner.color} />
                  <span>{g.task.title}</span>
                  <Button size="small" icon="plus" className={s.addBtn} aria-label={`Add a session to ${g.task.title}`} onClick={() => onNewSession(g.task.id)} />
                </div>
                <div className={s.metaRow}>
                  <span className={`${s.meta} ${g.due.late ? s.late : ""}`}>{g.dueText}</span>
                  <span className={s.segs} aria-hidden="true">{g.states.map((st, i) => <span key={i} className={s.seg} data-state={st} />)}</span>
                </div>
                {g.startsText && <span className={s.meta}>{g.startsText}</span>}
                <div className={s.rows}>
                  {g.rows.map((r) => {
                    const what: Dragged = { kind: "session", sessionId: r.sessionId, minutes: r.minutes, worked: 0 };
                    const title = `${g.task.title}, session ${r.number}`;
                    return (
                      <div
                        key={r.sessionId}
                        className={`${s.row} ${draggingId === r.sessionId ? s.dim : ""}`}
                        onPointerDown={(e) => onDragStart(e, what, `${g.task.title} · S${r.number} · ${r.minutes} min`)}
                      >
                        <span className={s.grip} aria-hidden="true" />
                        <span className={s.rowName}>Session {r.number}</span>
                        <span className={s.rowMeta}>{duration(r.minutes)}{misfits?.has(r.sessionId) && <span className={s.misfit}> · no longer fits {misfits.get(r.sessionId)}</span>}</span>
                        <Button size="small" icon="close" aria-label={`Delete ${title}`} title="Delete" onClick={() => onDeleteSession(r.sessionId)} />
                        <Button size="small" icon="calendar" aria-label={`Schedule ${title}`} onClick={() => onSchedule(what, title)} />
                      </div>
                    );
                  })}
                </div>
              </article>
            ))
          ))}

        {tab === "scheduled" &&
          (scheduled.length === 0 ? (
            <p className={s.empty}>Nothing placed yet. Drag a session from Unscheduled onto the day.</p>
          ) : (
            scheduled.map((d) => (
              <section key={d.date} aria-label={dayName(d.date, today)} style={{ display: "grid", gap: 4 }}>
                <div className={s.dayHead}>
                  <span className={`${s.chip} ${d.date === today ? s.chipOn : ""}`}>{dayName(d.date, today)}</span>
                  <span className={s.rule} />
                  <span className={s.code}>{duration(d.minutes)}</span>
                </div>
                {d.rows.map((r) => (
                  <button key={r.sessionId} className={s.srow} onClick={() => onShow(d.date, r.sessionId, r.start)}>
                    <CatMark color={r.owner.color} />
                    <span className={s.stime}>{range(r.start, r.end)}</span>
                    <span className={s.stitle}>{r.owner.title} · S{r.number}</span>
                    <span className={s.seg} data-state={r.state} aria-hidden="true" />
                    <span className="sr-only">, {r.state}. Show on the timebox.</span>
                  </button>
                ))}
              </section>
            ))
          ))}

        {tab === "projects" &&
          (projects.length === 0 ? (
            <p className={s.empty}>No active projects. A project is ongoing work with no due date, like a portfolio or learning a language. Create one on the <Link href="/tasks">Tasks page</Link>.</p>
          ) : (
            projects.map((p) => {
              const what: Dragged = { kind: "project", projectId: p.project.id, minutes: 60 };
              const title = `${p.project.title}, session ${p.next}`;
              return (
                <article key={p.project.id} className={s.card} aria-label={p.project.title}>
                  <div className={s.cardTitle}><CatMark color={p.owner.color} /><span className={s.projectName}>{p.project.title}</span>
                    <Button size="small" className={s.addBtn} aria-label={`Edit ${p.project.title}`} onClick={() => onEditProject(p.project.id)}>Edit</Button>
                  </div>
                  {p.target ? (
                    <div style={{ display: "grid", gap: 5 }}>
                      <span className={s.meta}>{duration(p.weekMinutes)} of {duration(p.target)} this week{p.openTasks > 0 && ` · ${plural(p.openTasks, "open task")}`}</span>
                      <span className={s.bar} role="img" aria-label={`${Math.round((p.weekMinutes / p.target) * 100)}% of the weekly target`}>
                        <i style={{ width: `${Math.min(100, (p.weekMinutes / p.target) * 100)}%` }} />
                      </span>
                    </div>
                  ) : (
                    <span className={s.meta}>{duration(p.weekMinutes)} this week · no weekly target{p.openTasks > 0 && ` · ${plural(p.openTasks, "open task")}`}</span>
                  )}
                  <div className={s.rows}>
                    <div className={s.row} onPointerDown={(e) => onDragStart(e, what, `${p.project.title} · S${p.next} · 60 min`)}>
                      <span className={s.grip} aria-hidden="true" />
                      <span className={s.rowName}>Session {p.next}</span>
                      <span className={s.rowMeta}>1 h · drag onto the day</span>
                      <Button size="small" icon="calendar" aria-label={`Schedule ${title}`} onClick={() => onSchedule(what, title)} />
                    </div>
                  </div>
                </article>
              );
            })
          ))}

        {tab === "projects" && archived.length > 0 && (
          <section aria-label="Archived projects" className={s.archived}>
            <div className={s.dayHead}><span className={s.chip}>Archived</span><span className={s.rule} /><span className={s.code}>{archived.length}</span></div>
            {archived.map((p) => (
              <div key={p.id} className={s.archivedRow}>
                <span>{p.title}</span>
                <Button size="small" icon="undo" aria-label={`Restore ${p.title}`} onClick={() => onRestoreProject(p.id)}>Restore</Button>
              </div>
            ))}
          </section>
        )}
      </div>
      {unscheduleHint && (
        <div className={s.unscheduleZone} aria-hidden="true">
          <span>Release to unschedule</span>
        </div>
      )}
    </Panel>
  );
});
