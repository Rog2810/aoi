"use client";
import { useState, type FormEvent } from "react";
import { archiveProject, saveProject } from "@/core/commands/projects";
import type { Project } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { plural } from "@/ui/format";
import { LabelFields } from "@/ui/LabelFields";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import s from "./timebox.module.css";

interface Props { open: boolean; project?: Project; snap: Snapshot; onClose: () => void; onSaved: (message: string) => void }

/** New project (from the Tasks page), or with `project` edit or archive one (from the Timebox). The form is rebuilt each time it opens. */
export default function ProjectDialog(props: Props) {
  return (
    <Dialog open={props.open} title={props.project ? "Edit project" : "New project"} onClose={props.onClose}>
      {props.open && <ProjectForm {...props} />}
    </Dialog>
  );
}

/** "2.5" or "2,5" to 150 minutes; blank means no target; NaN when it isn't a number, so the command explains. */
const targetOf = (hours: string): number | undefined => (hours.trim() === "" ? undefined : Number(hours.trim().replace(",", ".")) * 60);

function ProjectForm({ project, snap, onClose, onSaved }: Props) {
  const dispatch = useDispatch();
  const [form, setForm] = useState(() => ({
    title: project?.title ?? "",
    hours: project?.weeklyTargetMinutes ? String(Number((project.weeklyTargetMinutes / 60).toFixed(2))) : "",
    // Labels that no longer exist are dropped, so saving an older project doesn't fail on them.
    categoryIds: (project?.categoryIds ?? []).filter((id) => snap.categories.some((c) => c.id === id)),
    tagIds: (project?.tagIds ?? []).filter((id) => snap.tags.some((t) => t.id === id)),
    notes: project?.notes ?? "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(saveProject, { id: project?.id, title: form.title, notes: form.notes, categoryIds: form.categoryIds, tagIds: form.tagIds, weeklyTargetMinutes: targetOf(form.hours) });
    if (r.ok) {
      onSaved(project ? "Project saved." : `${form.title.trim()} added.`);
      return onClose();
    }
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  const planned = project ? snap.sessions.filter((x) => x.ownerId === project.id && !x.closed && x.workedMinutes === 0).length : 0;
  const archive = async () => {
    if (!project) return;
    const r = await dispatch(archiveProject, { id: project.id });
    if (!r.ok) return setGeneral(r.error);
    onSaved(`${project.title} archived${planned ? ` and ${plural(planned, "planned session")} removed` : ""}. You can restore it at the bottom of the Projects tab.`);
    onClose();
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <p className={s.meta}>For ongoing work with no due date. Plan sessions for it on the timebox, and link tasks to it when you create them.</p>
      <Field label="Title" id="pr-title" error={errors.title}>
        {(p) => <input {...p} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Portfolio website" autoFocus maxLength={80} />}
      </Field>
      <Field label="Weekly target in hours (optional)" id="pr-hours" error={errors.weeklyTargetMinutes}>
        {(p) => <input {...p} inputMode="decimal" value={form.hours} onChange={(e) => set("hours", e.target.value)} placeholder="2.5" />}
      </Field>
      <div className={formStyles.row}>
        <LabelFields idBase="pr" snap={snap} value={form} onChange={set} errors={errors} tagExample="Coding, Reading…" onError={setGeneral} />
      </div>
      <Field label="Notes (optional)" id="pr-notes">
        {(p) => <textarea {...p} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>

      {general && <FieldError>{general}</FieldError>}
      {project && planned > 0 && <p className={s.meta}>Archiving also removes {plural(planned, "planned session")} from the timebox. Time already worked is kept.</p>}
      <div className={formStyles.actions}>
        {project && <Button className={s.archive} onClick={() => void archive()}>Archive</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={project ? "check" : "plus"}>{project ? "Save changes" : "Create project"}</Button>
      </div>
    </form>
  );
}
