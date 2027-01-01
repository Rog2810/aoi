"use client";
import { useCallback, useState } from "react";
import type { Result } from "@/core/command";
import { deleteLayout, openLayout, setHomeLayout } from "@/core/commands/layouts";
import { activeLayout, homeLayout } from "@/core/layout";
import type { ID } from "@/core/model";
import { useDashboard } from "@/features/home/useDashboard";
import { useDispatch } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, Dialog, formStyles, Panel, Tabs, Toast } from "@/ui/parts";
import LayoutForm from "./LayoutForm";
import LayoutView from "./LayoutView";
import s from "./layouts.module.css";

const GUIDE: GuideStep[] = [
  { target: "layouts-tabs", title: "Your layouts", body: "Each tab is a page you put together, like one for focusing and one for looking back at the day. Aoi remembers which one you had open." },
  { target: "layouts-home", title: "Your own Home", body: "Use as Home makes this layout the page Aoi opens on, in place of the original Home. Changes to the layout show there too. Press it again to bring the original back." },
  { target: "layouts-page", title: "The page", body: "The widgets work just as they do on Home: click a task, event or graded work for its details, or start the timer. A clock button gives a session its time." },
  { target: "layouts-edit", title: "Changing a layout", body: "Edit opens the list of widgets above the page, which is drawn a little smaller but otherwise looks just as it will when you’re done. Drag a widget onto it, drag widgets to move them, and pull their edges to resize them. Changes save as you go, and Undo steps back." },
];

/** Layouts: pages of widgets the user puts together, with a tab for each. It fits the window, like Home. */
export default function LayoutsPage() {
  const { props, overlays } = useDashboard();
  const dispatch = useDispatch();
  const [editing, setEditing] = useState<ID | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const clearError = useCallback(() => setError(undefined), []);
  usePageGuide(GUIDE);

  if (!props) return <p role="status">Loading…</p>;
  const { layouts } = props.snap;
  const layout = activeLayout(props.snap);
  const isHome = Boolean(layout) && homeLayout(props.snap)?.id === layout?.id;
  const run = async (p: Promise<Result>) => {
    const r = await p;
    if (!r.ok) setError(r.error);
  };
  const created = (id: ID) => {
    setCreating(false);
    setEditing(id);
  };

  if (!layout) {
    return (
      <>
        <h1 className="sr-only">Layouts</h1>
        <Panel title="Make your first layout" id="layouts-first" className={s.first} guide="layouts-tabs">
          <p className={s.intro}>A layout is a page you put together from widgets. Make as many as you like and switch between them. You can change everything about one later.</p>
          <LayoutForm layouts={layouts} onCreated={created} />
        </Panel>
      </>
    );
  }

  return (
    <>
      <h1 className="sr-only">Layouts</h1>
      <LayoutView
        key={layout.id}
        layout={layout}
        props={props}
        editing={editing === layout.id}
        onEdit={() => setEditing(layout.id)}
        onDone={() => setEditing(null)}
        onDelete={() => setDeleting(true)}
        onError={setError}
        bar={(edit) => (
          <div className={s.bar}>
            <div className={s.tabs} data-guide="layouts-tabs" data-scroll="">
              <Tabs idBase="layouts" label="Layouts" value={layout.id} onChange={(id) => void run(dispatch(openLayout, { id }))} tabs={layouts.map((l) => ({ id: l.id, label: l.name }))} />
            </div>
            <Button icon="plus" aria-label="New layout" onClick={() => setCreating(true)} />
            <span className={s.space} />
            <div className={s.tools}>
              <span data-guide="layouts-home">
                <Button icon="home" onClick={() => void run(dispatch(setHomeLayout, { id: isHome ? null : layout.id }))}>{isHome ? "Stop using as Home" : "Use as Home"}</Button>
              </span>
              <span data-guide="layouts-edit"><Button icon="edit" onClick={edit}>Edit</Button></span>
            </div>
          </div>
        )}
      />

      <Dialog open={creating} title="New layout" onClose={() => setCreating(false)}>
        {creating && <LayoutForm layouts={layouts} current={layout} onCreated={created} onCancel={() => setCreating(false)} />}
      </Dialog>
      <Dialog open={deleting} title="Delete this layout?" onClose={() => setDeleting(false)}>
        <p>“{layout.name}” will be deleted. This can’t be undone. {isHome && "Home goes back to the original. "}Your tasks, events and reminders stay.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setDeleting(false)}>Keep it</Button>
          <Button variant="danger" onClick={async () => { setDeleting(false); setEditing(null); await run(dispatch(deleteLayout, { id: layout.id })); }}>Delete</Button>
        </div>
      </Dialog>
      {overlays}
      {error && <Toast message={error} tone="error" onDone={clearError} />}
    </>
  );
}
