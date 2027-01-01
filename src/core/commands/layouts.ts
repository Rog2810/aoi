/** Commands for the Layouts page: named pages of widgets the user arranges. */
import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, touch, type Command, type Ctx } from "../command";
import { activeLayout, layoutProblem } from "../layout";
import type { ID, PlacedWidget } from "../model";

/** Short, so a few layouts' tabs fit side by side. */
export const LAYOUT_NAME_MAX = 24;

function nameProblem(ctx: Ctx, name: string, id: ID): string | null {
  const clean = name.trim();
  if (!clean) return "Give the layout a name.";
  if (clean.length > LAYOUT_NAME_MAX) return `Keep it to ${LAYOUT_NAME_MAX} characters.`;
  if (ctx.snap.layouts.some((l) => l.id !== id && l.name.toLowerCase() === clean.toLowerCase())) return `There is already a layout called “${clean}”.`;
  return null;
}

/** Adds a layout after the others and opens it. */
export const createLayout: Command<{ id: ID; name: string; widgets: PlacedWidget[] }> = (ctx, { id, name, widgets }) => {
  if (ctx.snap.layouts.some((l) => l.id === id)) return fail("That id is already in use.");
  const bad = nameProblem(ctx, name, id);
  if (bad) return fail(bad, { name: bad });
  const problem = layoutProblem(widgets);
  if (problem) return fail(problem);
  const order = Math.max(0, ...ctx.snap.layouts.map((l) => l.order)) + 1;
  return done(new ChangeBuilder().put("layouts", { id, ...stamp(ctx), name: name.trim(), order, widgets }).put("meta", { ...ctx.snap.settings, layoutId: id }));
};

/** Remembers which layout is on show, so the page opens on it next time. */
export const openLayout: Command<{ id: ID }> = (ctx, { id }) => {
  if (!ctx.snap.layouts.some((l) => l.id === id)) return fail("That layout no longer exists.");
  return done(new ChangeBuilder().put("meta", { ...ctx.snap.settings, layoutId: id }));
};

/** Makes a layout take Home's place, or with null brings the original Home back. */
export const setHomeLayout: Command<{ id: ID | null }> = (ctx, { id }) => {
  if (id !== null && !ctx.snap.layouts.some((l) => l.id === id)) return fail("That layout no longer exists.");
  return done(new ChangeBuilder().put("meta", { ...ctx.snap.settings, homeLayoutId: id }));
};

export const renameLayout: Command<{ id: ID; name: string }> = (ctx, { id, name }) => {
  const layout = ctx.snap.layouts.find((l) => l.id === id);
  if (!layout) return fail("That layout no longer exists.");
  const bad = nameProblem(ctx, name, id);
  if (bad) return fail(bad, { name: bad });
  return done(new ChangeBuilder().put("layouts", { ...touch(layout, ctx), name: name.trim() }));
};

/** Saves where the widgets are. */
export const arrangeLayout: Command<{ id: ID; widgets: PlacedWidget[] }> = (ctx, { id, widgets }) => {
  const layout = ctx.snap.layouts.find((l) => l.id === id);
  if (!layout) return fail("That layout no longer exists.");
  const problem = layoutProblem(widgets);
  if (problem) return fail(problem);
  return done(new ChangeBuilder().put("layouts", { ...touch(layout, ctx), widgets }));
};

/** Deletes a layout. If it was on show, the one before it opens (or the new first one). If it was Home, the original Home is back. What its widgets show is kept. */
export const deleteLayout: Command<{ id: ID }> = (ctx, { id }) => {
  const at = ctx.snap.layouts.findIndex((l) => l.id === id);
  if (at < 0) return fail("That layout no longer exists.");
  const b = new ChangeBuilder().del("layouts", id);
  const { settings } = ctx.snap;
  const rest = ctx.snap.layouts.filter((l) => l.id !== id);
  const layoutId = activeLayout(ctx.snap)?.id === id ? (rest[Math.max(0, at - 1)]?.id ?? null) : settings.layoutId;
  const homeLayoutId = settings.homeLayoutId === id ? null : settings.homeLayoutId;
  if (layoutId !== settings.layoutId || homeLayoutId !== settings.homeLayoutId) b.put("meta", { ...settings, layoutId, homeLayoutId });
  return done(b);
};
