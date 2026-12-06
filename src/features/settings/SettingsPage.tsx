"use client";
import { useCallback, useState } from "react";
import type { LabelKind } from "@/core/commands/labels";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Toast } from "@/ui/parts";
import AppearancePanel from "./AppearancePanel";
import DataPanel from "./DataPanel";
import GeneralPanel from "./GeneralPanel";
import LabelDetail from "./LabelDetail";
import LabelsPanel from "./LabelsPanel";
import { useLabelActions, type Notice } from "./useLabelActions";
import { sortedLabels } from "./view";
import s from "./settings.module.css";

/** The ⓘ guide's stops. Each `target` matches a panel's `guide` prop. */
const GUIDE: GuideStep[] = [
  { target: "settings-general", title: "General", body: "When your day ends, which day starts the week, and sounds. Changes save as you make them." },
  { target: "settings-appearance", title: "Appearance", body: "Pick a theme: it changes only how Aoi looks, never what it shows. Light or dark is a separate choice; every theme has both." },
  { target: "settings-labels", title: "Labels", body: "Your categories, tags and task types. Click a card for its numbers and notes; recolour, reorder, merge or delete them here." },
  { target: "settings-data", title: "Data", body: "Tidy up links to deleted labels, load demo data into an empty Aoi, or clear everything." },
];

/**
 * The Settings page. This outer part only waits for the data and the clock; the real page is SettingsContent.
 * Splitting it this way means SettingsContent always has data, so its hooks never need a "not loaded yet" case.
 */
// Tutorial: `export default` is what page.tsx imports. Hooks (useSnapshot, useClock,
// usePageGuide) must run on every render, so they come before the early return.
// Tutorial: `export default` is what page.tsx imports. Hooks (useSnapshot, useClock,
// usePageGuide) must run on every render, so they come before the early return.
export default function SettingsPage() {
  const snap = useSnapshot();
  const clock = useClock();
  usePageGuide(GUIDE);
  if (!snap || !clock) return <p role="status">Loading…</p>;
  return <SettingsContent snap={snap} clock={clock} />;
}

/**
 * It owns the state that more than one panel needs (which label tab is showing, which label's details are open,
 * the notice at the bottom) and passes it down; each panel does the rest itself.
 */
// Tutorial: "lifting state up": state that two panels share lives in their parent, which passes
// the value and a setter down as props.
// Tutorial: "lifting state up": state that two panels share lives in their parent, which passes
// the value and a setter down as props.
function SettingsContent({ snap, clock }: { snap: Snapshot; clock: { now: Date; today: DateKey } }) {
  const [kind, setKind] = useState<LabelKind>("category");
  const [selected, setSelected] = useState<ID | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error"; action?: { label: string; onClick: () => void } }>();
  const say: Notice = useCallback((message, tone = "info", action) => setNotice({ message, tone, action }), []);
  const clearNotice = useCallback(() => setNotice(undefined), []);
  // Merge and Delete (with their dialogs) are shared by the list and the details panel.
  const actions = useLabelActions(snap, kind, say, (id) => setSelected((cur) => (cur === id ? null : cur)));
  const label = sortedLabels(snap, kind).find((x) => x.id === selected);

  return (
    <div className={s.page} data-scroll>
      <div className={s.toolbar} data-surface="page">
        <h1 className={s.pageTitle}>Settings</h1>
        <span className={s.hint}>Changes save as you make them</span>
      </div>

      <div className={`${s.grid} ${label ? s.withPanel : ""}`}>
        {/* key: if the settings are replaced (cleared, another tab), the day-end box starts again from the saved value. */}
        <div className={s.col}>
          <GeneralPanel key={snap.settings.dayEndMinute} settings={snap.settings} onNotice={say} />
          <DataPanel snap={snap} onNotice={say} />
        </div>
        <div className={s.col}>
        <AppearancePanel settings={snap.settings} onNotice={say} />
        <LabelsPanel
          snap={snap}
          kind={kind}
          onKind={(k) => { setKind(k); setSelected(null); }}
          selected={selected}
          onOpen={setSelected}
          askMerge={actions.askMerge}
          askDelete={actions.askDelete}
          onNotice={say}
        />
        </div>
      </div>

      {label && (
        <LabelDetail
          key={label.id}
          snap={snap}
          kind={kind}
          label={label}
          today={clock.today}
          nowMinute={nowMinute(clock.today, clock.today, clock.now) ?? 0}
          onClose={() => setSelected(null)}
          onMerge={() => actions.askMerge(label)}
          onDelete={() => actions.askDelete(label)}
          onNotice={say}
        />
      )}
      {actions.dialogs}
      {notice && <Toast message={notice.message} tone={notice.tone} action={notice.action} onDone={clearNotice} />}
    </div>
  );
}
