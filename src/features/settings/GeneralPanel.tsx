// src/features/settings/GeneralPanel.tsx
"use client";
import { useState } from "react";
import { updateSettings, type SettingsChange } from "@/core/commands/settings";
import { MAX_DAY_END_MINUTE } from "@/core/day";
import type { Settings } from "@/core/model";
import { useDispatch } from "@/store/react";
import { hm } from "@/ui/format";
import { FieldError, Panel } from "@/ui/parts";
import { TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";
import s from "./settings.module.css";

/** A row of toggle chips where exactly one is pressed (like radio buttons, styled as chips). */
function ChipChoice<T extends string | number | boolean>({ label, value, options, onPick }: {
  label: string; value: T; options: { value: T; label: string }[]; onPick: (value: T) => void;
}) {
  return (
    <div className={s.chips} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={s.chip} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** "17:30" → 1050, or null when it isn't a time. */
function minutesOf(text: string): number | null {
  const t = parseTimeText(text);
  if (t === null) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Theme, day end, week start and sounds. Every change is saved straight away with the updateSettings command
 * (there is no Save button), and a short notice says so.
 */
export default function GeneralPanel({ settings, onNotice }: { settings: Settings; onNotice: (message: string, tone?: "info" | "error") => void }) {
  const dispatch = useDispatch();
  // The day-end box holds text while you type; it is saved when you leave the box or press Enter.
  const [dayText, setDayText] = useState(hm(settings.dayEndMinute));
  const [dayError, setDayError] = useState<string>();

  const save = async (change: SettingsChange, message?: string) => {
    const r = await dispatch(updateSettings, change);
    if (!r.ok) return onNotice(r.error, "error");
    if (message) onNotice(message);
  };

  const saveDayEnd = () => {
    const m = minutesOf(dayText);
    if (m === null || m > MAX_DAY_END_MINUTE) return setDayError("Choose a time between 00:00 and 12:00.");
    setDayError(undefined);
    if (m !== settings.dayEndMinute) void save({ dayEndMinute: m }, `Saved. Your day now ends at ${hm(m)}.`);
  };

  // The help line explains the setting with the user's own time.
  const shown = minutesOf(dayText);
  const dayHelp =
    shown === null || shown > MAX_DAY_END_MINUTE ? "Type a time between 00:00 and 12:00, like 4:00 or 0130."
      : shown === 0 ? "Days change at midnight."
        : `Until ${hm(shown)} it still counts as the day before: work at ${hm(Math.max(0, shown - 60))} lands on yesterday, and the timebox runs to ${hm(shown)} the next morning.`;

  return (
    <Panel title="General" id="settings-general" code="01 / SYS" style={{ gridArea: "general" }} guide="settings-general">
      <div className={s.setting}>
        <span className={s.name}>Theme</span>
        <div className={s.control}>
          <ChipChoice label="Theme" value={settings.theme} onPick={(theme) => void save({ theme })}
            options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          <p className={s.help}>{settings.theme === "system" ? "Follows your device." : `Always ${settings.theme}.`} The moon button in the top bar switches it too.</p>
        </div>
      </div>

      <div className={s.setting}>
        <label className={s.name} htmlFor="day-end" id="day-end-label">Day ends at</label>
        {/* onBlur bubbles up from the text box inside, so leaving the box saves. */}
        <div className={s.control} onBlur={saveDayEnd} onKeyDown={(e) => e.key === "Enter" && saveDayEnd()}>
          <div className={s.time}>
            <TimeInput id="day-end" value={dayText} onChange={(v) => { setDayText(v); setDayError(undefined); }} placeholder="04:00"
              invalid={Boolean(dayError)} describedBy={dayError ? "day-end-err" : "day-end-help"} />
          </div>
          <p className={s.help} id="day-end-help">{dayHelp}</p>
          {dayError && <FieldError id="day-end-err">{dayError}</FieldError>}
        </div>
      </div>

      <div className={s.setting}>
        <span className={s.name}>Week starts</span>
        <div className={s.control}>
          <ChipChoice label="Week starts on" value={settings.weekStart} onPick={(weekStart) => void save({ weekStart })}
            options={[{ value: 1 as const, label: "Monday" }, { value: 0 as const, label: "Sunday" }]} />
          <p className={s.help}>For the month calendar, date pickers and weekly missions.</p>
        </div>
      </div>

      <div className={s.setting}>
        <span className={s.name}>Sounds</span>
        <div className={s.control}>
          <ChipChoice label="Sounds" value={settings.sound} onPick={(sound) => void save({ sound })}
            options={[{ value: false, label: "Off" }, { value: true, label: "On" }]} />
          <p className={s.help}>Clicks and confirmations play the sound files in the app’s sounds folder. Swap them for your own.</p>
        </div>
      </div>
    </Panel>
  );
}
