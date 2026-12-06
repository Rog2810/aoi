"use client";
import { updateSettings, type SettingsChange } from "@/core/commands/settings";
import type { Settings } from "@/core/model";
import { useDispatch } from "@/store/react";
import { Panel } from "@/ui/parts";
import { THEMES, type Mode, type ThemeDef } from "@/ui/themes/registry";
import { useResolvedLook } from "@/ui/themes/useLook";
import s from "./settings.module.css";

const MODES: { value: Settings["mode"]; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match system" },
];

/**
 * A tiny Home drawn in a theme: its own data-theme and data-mode attributes make the theme's tokens apply inside
 * it, whatever theme the page itself is in. Decorative: the card's text names the theme.
 */
function Preview({ theme, mode }: { theme: ThemeDef; mode: Mode }) {
  return (
    <span className={s.preview} data-theme={theme.id} data-mode={mode} aria-hidden="true">
      <span className={s.pvTop}><i className={s.pvWord}>Aoi</i><i className={s.pvLine} /></span>
      <span className={s.pvGrid}>
        <span className={`${s.pvBox} ${s.pvCal}`}>
          {[0, 2, 1, 0, 3, 4, 1, 2, 0, 1, 3, 0, 2, 1].map((l, i) => <i key={i} data-level={l} />)}
        </span>
        <span className={`${s.pvBox} ${s.pvAgenda}`}><i /><i /><i /><i /></span>
        <span className={`${s.pvBox} ${s.pvDay}`}><i className={s.pvBlock} /><i className={s.pvNow} /></span>
        <span className={s.pvBox}><i className={s.pvRing} /></span>
        <span className={s.pvBox} />
      </span>
    </span>
  );
}

/**
 * Settings › Appearance: the theme cards and the light/dark control beside them. Picking a card applies the theme
 * at once, with no reload; both choices are saved like every other setting (and mirrored on this device so the
 * next launch paints in them straight away).
 */
export default function AppearancePanel({ settings, onNotice }: { settings: Settings; onNotice: (message: string, tone?: "info" | "error") => void }) {
  const dispatch = useDispatch();
  const { theme: current, mode } = useResolvedLook(settings);
  const save = async (change: SettingsChange) => {
    const r = await dispatch(updateSettings, change);
    if (!r.ok) onNotice(r.error, "error");
  };

  return (
    <Panel title="Appearance" id="settings-appearance" style={{ gridArea: "appearance" }} guide="settings-appearance">
      <div className={s.appearance}>
        <div className={s.themes} role="radiogroup" aria-label="Theme" data-scroll="drag">
          {THEMES.map((t) => {
            const on = t.id === current.id;
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} className={s.themeCard} onClick={() => !on && void save({ theme: t.id })}>
                <Preview theme={t} mode={mode} />
                <span className={s.themeName}>{t.name}</span>
                <span className={s.help}>{t.blurb}</span>
              </button>
            );
          })}
        </div>
        <div className={s.modeBox}>
          <span className={s.name}>Mode</span>
          <div className={s.chips} role="group" aria-label="Light or dark">
            {MODES.map((m) => (
              <button key={m.value} type="button" className={s.chip} aria-pressed={settings.mode === m.value} onClick={() => void save({ mode: m.value })}>{m.label}</button>
            ))}
          </div>
          <p className={s.help}>{settings.mode === "system" ? `Follows your device (${mode} now).` : `Always ${settings.mode}.`} Every theme has both. The moon button in the top bar switches it too.</p>
        </div>
      </div>
    </Panel>
  );
}
