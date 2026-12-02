import { ChangeBuilder } from "../changeset";
import { done, fail, type Command } from "../command";
import { MAX_DAY_END_MINUTE } from "../day";
import type { Settings } from "../model";

export type SettingsChange = Partial<Omit<Settings, "id">>;

export const updateSettings: Command<SettingsChange> = (ctx, change) => {
  const next: Settings = { ...ctx.snap.settings, ...change, id: "settings" };
  if (!Number.isInteger(next.dayEndMinute) || next.dayEndMinute < 0 || next.dayEndMinute > MAX_DAY_END_MINUTE) {
    return fail("Your day can end between midnight and noon.", { dayEndMinute: "Choose a time between midnight and noon." });
  }
  if (next.weekStart !== 0 && next.weekStart !== 1) return fail("The week starts on Sunday or Monday.");
  return done(new ChangeBuilder().put("meta", next));
};
