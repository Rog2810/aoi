import { ChangeBuilder } from "../changeset";
import { done, fail, type Command } from "../command";
import { MAX_DAY_END_MINUTE } from "../day";
import type { Settings } from "../model";

export type SettingsChange = Partial<Omit<Settings, "id" | "layoutId" | "homeLayoutId" | "lastBackupAt">>; // see openLayout, setHomeLayout and noteBackup

export const updateSettings: Command<SettingsChange> = (ctx, change) => {
  const next: Settings = { ...ctx.snap.settings, ...change, id: "settings" };
  if (!Number.isInteger(next.dayEndMinute) || next.dayEndMinute < 0 || next.dayEndMinute > MAX_DAY_END_MINUTE) {
    return fail("Your day can end between midnight and noon.", { dayEndMinute: "Choose a time between midnight and noon." });
  }
  if (next.weekStart !== 0 && next.weekStart !== 1) return fail("The week starts on Sunday or Monday.");
  if (next.mode !== "system" && next.mode !== "light" && next.mode !== "dark") return fail("Choose light, dark or match your device.");
  if (typeof next.showClasses !== "boolean") return fail("Classes can be shown or hidden.");
  if (typeof next.theme !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(next.theme)) return fail("That theme doesn't exist.");
  return done(new ChangeBuilder().put("meta", next));
};
