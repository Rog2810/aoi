/** Commands for the Home page: claiming missions and keeping reminders. */
import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command } from "../command";
import type { ID } from "../model";
import { claimIsCurrent, missions } from "../missions";
import { NAME_MAX } from "./labels";

/** Claims a reached mission. Claims from past days and weeks are dropped at the same time. */
export const claimMission: Command<{ key: string }> = (ctx, { key }) => {
  const today = todayOf(ctx);
  const m = missions(ctx.snap, today).find((x) => x.key === key);
  if (!m) return fail("That mission is no longer running.");
  if (m.claimed) return fail("That mission is already complete.");
  if (!m.claimable) return fail("That mission isn't reached yet.");
  const kept = ctx.snap.missions.claimed.filter((k) => claimIsCurrent(k, today, ctx.snap.settings.weekStart));
  return done(new ChangeBuilder().put("meta", { id: "missions", claimed: [...kept, key] }));
};

export const REMINDER_MAX_DAYS = 365;

export interface ReminderInput { title: string; everyDays: number }

function validateReminder({ title, everyDays }: ReminderInput): Record<string, string> {
  const name = title.trim();
  const fields: Record<string, string> = {};
  if (!name) fields.title = "Give the reminder a name.";
  else if (name.length > NAME_MAX) fields.title = `Keep it to ${NAME_MAX} characters.`;
  if (!Number.isInteger(everyDays) || everyDays < 1 || everyDays > REMINDER_MAX_DAYS) fields.everyDays = `Enter a whole number of days from 1 to ${REMINDER_MAX_DAYS}.`;
  return fields;
}

/** A new reminder, counted as done today. `everyDays` is how often it should be done; it is required. */
export const createReminder: Command<ReminderInput & { id: ID }> = (ctx, { id, ...i }) => {
  const fields = validateReminder(i);
  if (Object.keys(fields).length) return fail(Object.values(fields)[0], fields);
  return done(new ChangeBuilder().put("reminders", { id, ...stamp(ctx), title: i.title.trim(), lastDoneDay: todayOf(ctx), everyDays: i.everyDays }));
};

/** Renames a reminder or changes how often it is due. Its count (days since last done) stays as it is. */
export const updateReminder: Command<ReminderInput & { id: ID }> = (ctx, { id, ...i }) => {
  const r = ctx.snap.reminders.find((x) => x.id === id);
  if (!r) return fail("That reminder no longer exists.");
  const fields = validateReminder(i);
  if (Object.keys(fields).length) return fail(Object.values(fields)[0], fields);
  return done(new ChangeBuilder().put("reminders", { ...touch(r, ctx), title: i.title.trim(), everyDays: i.everyDays }));
};

/** Marks a reminder done today, which resets its "days since" to 0. */
export const doneReminder: Command<{ id: ID }> = (ctx, { id }) => {
  const r = ctx.snap.reminders.find((x) => x.id === id);
  if (!r) return fail("That reminder no longer exists.");
  const today = todayOf(ctx);
  if (r.lastDoneDay === today) return fail("Already done today.");
  return done(new ChangeBuilder().put("reminders", { ...touch(r, ctx), lastDoneDay: today, previousDoneDay: r.lastDoneDay }));
};

/** Takes back today's Done, so the count goes back to what it was. */
export const undoReminder: Command<{ id: ID }> = (ctx, { id }) => {
  const r = ctx.snap.reminders.find((x) => x.id === id);
  if (!r) return fail("That reminder no longer exists.");
  const before = r.previousDoneDay;
  if (r.lastDoneDay !== todayOf(ctx) || !before) return fail("There's nothing to undo.");
  const { previousDoneDay: _, ...rest } = touch(r, ctx); // eslint-disable-line @typescript-eslint/no-unused-vars
  return done(new ChangeBuilder().put("reminders", { ...rest, lastDoneDay: before }));
};

export const deleteReminder: Command<{ id: ID }> = (ctx, { id }) => {
  if (!ctx.snap.reminders.some((x) => x.id === id)) return fail("That reminder no longer exists.");
  return done(new ChangeBuilder().del("reminders", id));
};
