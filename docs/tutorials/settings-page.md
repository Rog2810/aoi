# Building a page in Aoi: the Settings page, step by step

This walks you through building the Settings page from the mockup on the design canvas, one file at a time. Each
step says **what** to do, **why** it's done that way, and **how the file connects** to the rest. By the end you
should be able to build the next page (Calendar, say) on your own, with only small pointers from me.

The code has been typechecked, tested and built, so if you copy it exactly it works. Even better: type it in yourself
and read the comments as you go. Comments that start with `Tutorial:` are there to teach; delete them or keep them,
whichever helps. All other comments are the project's normal comments and should stay.

**Time:** about 2–3 hours if you type it in, less if you paste and read.

---

## Contents

0. [Before you start](#0-before-you-start)
1. [How a page is put together](#1-how-a-page-is-put-together)
2. [Step 1: The data (model.ts)](#step-1-the-data-modelts)
3. [Step 2: Commands: how the page changes data](#step-2-commands-how-the-page-changes-data)
4. [Step 3: Test the commands](#step-3-test-the-commands)
5. [Step 4: View helpers: what the page shows](#step-4-view-helpers-what-the-page-shows)
6. [Step 5: The route and the menu](#step-5-the-route-and-the-menu)
7. [Step 6: The stylesheet](#step-6-the-stylesheet)
8. [Step 7: Two small shared additions](#step-7-two-small-shared-additions)
9. [Step 8: The General panel](#step-8-the-general-panel)
10. [Step 9: The Data panel](#step-9-the-data-panel)
11. [Step 10: Shared Merge and Delete (a custom hook)](#step-10-shared-merge-and-delete-a-custom-hook)
12. [Step 11: The Labels panel](#step-11-the-labels-panel)
13. [Step 12: The details panel](#step-12-the-details-panel)
14. [Step 13: The page that ties it together](#step-13-the-page-that-ties-it-together)
15. [Step 14: Check everything](#step-14-check-everything)
16. [Step 15: Commit](#step-15-commit)
17. [Building the next page on your own](#building-the-next-page-on-your-own)
18. [Cheat sheet: the TypeScript and React you met](#cheat-sheet-the-typescript-and-react-you-met)

---

## 0. Before you start

1. Open the project in VS Code and a terminal (PowerShell) in the project folder.
2. Make sure you're on the `rebuild` branch and have no unsaved work:
   ```powershell
   git status
   ```
   It should say `On branch rebuild` and `nothing to commit, working tree clean`.
3. Start the dev server in its own terminal and leave it running:
   ```powershell
   npm run dev
   ```
   Open <http://localhost:3000>. The page reloads by itself every time you save a file.
4. Keep the mockup open next to it: the **Settings page** board on the design canvas.

**What you'll build:** three panels that fit the window.
- **General:** theme, when your day ends, week start, sounds.
- **Labels:** categories, tags and task types. Each label is a card you can recolour, reorder, merge or delete, and
  clicking a card opens a details panel with numbers, notes and what's coming up.
- **Data:** remove broken links, load demo data, clear everything.

---

## 1. How a page is put together

Every page in the rebuilt app uses the same layers. Data flows **down** to the screen, and changes flow **up**
through commands:

```
 READING                                              WRITING
 ───────                                              ───────
 Database (IndexedDB, via Dexie)                      You click a button
        │                                                    │
        ▼                                                    ▼
 useSnapshot()  ── all the data, kept live           dispatch(command, args)
        │                                                    │
        ▼                                                    ▼
 Page component (features/<page>/XPage.tsx)          command(ctx, args)  ── a pure function in core/commands/
        │                                             returns fail("message") or done(changes)
        ▼                                                    │
 view.ts helpers ── work out what to show                    ▼
        │                                             run() saves all changes in ONE transaction
        ▼                                                    │
 Panels / rows / dialogs (the JSX you see)                   ▼
                                                      the database changed → useSnapshot() updates
                                                      → every component redraws with the new data
```

Two rules hold this together:

- **Components never write to the database directly.** They call `dispatch(someCommand, args)`. Commands are where
  the rules live ("a name can't be empty", "a task has at most two categories"), so the rules are in one place and
  can be tested without a browser.
- **Only facts are stored.** Anything that can be worked out (how many tasks use a label, what's coming up) is
  calculated in `view.ts` or `core/derive.ts` every time, never saved. That way it can never be out of date.

### Where things live

| Folder / file | What goes there | Settings page files |
|---|---|---|
| `src/core/model.ts` | The shape of every stored record (TypeScript types). | add `notes` to labels |
| `src/core/commands/*.ts` | Commands: the only way data changes. Pure functions. | `labels.ts`, `data.ts` |
| `tests/core/*.test.ts` | Tests for commands. | `settings.test.ts` (new) |
| `src/features/<page>/view.ts` | What a page shows, worked out from the data. Pure functions. | `settings/view.ts` (new) |
| `tests/features/*.test.ts` | Tests for view helpers. | `settingsView.test.ts` (new) |
| `src/features/<page>/*.tsx` | The page's components (what you see). | `settings/*.tsx` (new) |
| `src/features/<page>/<page>.module.css` | The page's styles. | `settings.module.css` (new) |
| `src/app/(v2)/<route>/page.tsx` | The URL. Tiny: it just shows the page component. | `settings/page.tsx` (new) |
| `src/ui/` | Pieces every page shares: `Button`, `Panel`, `Dialog`, `SidePanel`, `Tabs`, `Toast`, pickers, icons, the Shell (top bar and menu). | small additions |

**Order of work:** data → commands → tests → view helpers → route → styles → components → page. Going bottom-up means
that by the time you write a component, everything it needs already exists and is tested.

---

## Step 1: The data (model.ts)

The mockup lets you write notes on a category, tag or task type. That's new information, so it needs a place in the
stored record.

Open `src/core/model.ts` and add an optional `notes` field to `Category`, `Tag` and `TaskType`:

```ts
// src/core/model.ts
export interface Category extends Base {
  name: string;
  color: CategoryColor;
  order: number;
  /** The user's own notes, written in Settings. */
  notes?: string; // Tutorial: the ? makes it optional, so every label saved before today is still valid.
}

export interface Tag extends Base {
  name: string;
  order: number;
  notes?: string;
}

export interface TaskType extends Base {
  name: string;
  notes?: string;
}
```

**Why optional?** Labels already in your database don't have notes. With `?`, TypeScript accepts records with or
without it, and the code has to handle "no notes" (`label.notes ?? ""` means "the notes, or an empty string if there
are none").

**Do I need a database migration?** No. Dexie stores whole objects; the schema in `src/store/db.ts` only lists the
fields used for *looking things up* (indexes). A new field that you never search by needs no schema change.

**Check:** save, and the terminal running `npm run dev` should show no errors. You can also run the typechecker any
time:

```powershell
npx tsc --noEmit
```

No output means no type errors.

---

## Step 2: Commands: how the page changes data

The Settings page needs to: rename, recolour, reorder, merge and delete labels, save notes, put a deleted label
back (Undo), and remove broken links. Each of these is a **command**.

### How a command works

```ts
type Command<A> = (ctx: Ctx, args: A) => Result;
```

- `ctx.snap` is all the data at this moment (read it, never change it).
- `args` is whatever the button passes in (for rename: `{ kind, id, name }`).
- It returns `fail("message")` when something's wrong, or `done(changes)` with everything to save.
- `ChangeBuilder` collects the changes: `.put(table, record)` saves a record, `.del(table, id)` deletes one.
- `touch(record, ctx)` makes a copy marked as edited now (it bumps `updatedAt` and `rev`).

The store then saves the whole changeset in **one transaction**: all of it or none of it. That's what stops "half a
merge" from ever happening (tasks moved over but the old label not deleted).

### 2a. Label commands

Open `src/core/commands/labels.ts`.

First, change the two imports at the top so they bring in what the new code uses:

```ts
import { done, fail, stamp, touch, type Command, type Ctx } from "../command";
import { CATEGORY_COLORS, type Category, type CategoryColor, type ID, type Tag, type TaskType } from "../model";
```

And update the file's top comment, since renaming and the rest now live here:

```ts
 * Renaming, recolouring, reordering, merging and deleting (the Settings page) are further down.
```

Then add this at the **end** of the file:

```ts
// src/core/commands/labels.ts (add at the end of the file)
/* ------------------------------------------------------------------ managing labels (Settings page) */

/**
 * The three kinds of label share these commands. `kind` says which table to use; the rest of the app stores
 * categories and tags as id lists (categoryIds, tagIds) on tasks, events and projects, and a task type as one id
 * (typeId) on tasks.
 */
// Tutorial: a union type. A LabelKind can only ever be one of these three strings, and TypeScript
// will complain if you pass anything else (try kind: "colour" and see the red underline).
// Tutorial: a union type. A LabelKind can only ever be one of these three strings, and TypeScript
// will complain if you pass anything else (try kind: "colour" and see the red underline).
export type LabelKind = "category" | "tag" | "type";

// Tutorial: `as const` makes these exact values ("categories", not just any string), so TABLE[kind]
// is known to be a real table name.
// Tutorial: `as const` makes these exact values ("categories", not just any string), so TABLE[kind]
// is known to be a real table name.
const TABLE = { category: "categories", tag: "tags", type: "taskTypes" } as const;
const WORD = { category: "category", tag: "tag", type: "task type" } as const;

/** The label records of one kind. */
export const labelsOf = (snap: Snapshot, kind: LabelKind): (Category | Tag | TaskType)[] => snap[TABLE[kind]];

/** How many tasks, events and projects use a label right now. */
export function labelUses(snap: Snapshot, kind: LabelKind, id: ID): { tasks: number; events: number; projects: number } {
  if (kind === "type") return { tasks: snap.tasks.filter((t) => t.typeId === id).length, events: 0, projects: 0 };
  const field = kind === "category" ? "categoryIds" : "tagIds";
  return {
    tasks: snap.tasks.filter((t) => t[field].includes(id)).length,
    events: snap.events.filter((e) => e[field].includes(id)).length,
    projects: snap.projects.filter((p) => p[field].includes(id)).length,
  };
}

/**
 * Replaces the label `from` with `to` (or removes it when `to` is null) on every task, event and project that has
 * it, as changes on `b`. Shared by merge and delete. A record that already has `to` just loses `from`, so a task
 * never ends up with the same category twice (and never with more than two).
 */
// Tutorial: this helper doesn't return anything; it adds changes to the builder `b` it is given.
// Merge and delete both call it, so the "move everything over" logic lives in one place.
// Tutorial: this helper doesn't return anything; it adds changes to the builder `b` it is given.
// Merge and delete both call it, so the "move everything over" logic lives in one place.
function swapLabel(ctx: Ctx, b: ChangeBuilder, kind: LabelKind, from: ID, to: ID | null) {
  if (kind === "type") {
    for (const t of ctx.snap.tasks) if (t.typeId === from) b.put("tasks", { ...touch(t, ctx), typeId: to ?? undefined });
    return;
  }
  const field = kind === "category" ? "categoryIds" : "tagIds";
  // Tutorial: map replaces `from` with `to` (or null), filter drops the nulls, and new Set(...)
  // removes doubles. [...set] turns the Set back into an array.
  // Tutorial: map replaces `from` with `to` (or null), filter drops the nulls, and new Set(...)
  // removes doubles. [...set] turns the Set back into an array.
  const swap = (ids: ID[]) => [...new Set(ids.map((x) => (x === from ? to : x)).filter((x): x is ID => x !== null))];
  for (const t of ctx.snap.tasks) if (t[field].includes(from)) b.put("tasks", { ...touch(t, ctx), [field]: swap(t[field]) });
  for (const e of ctx.snap.events) if (e[field].includes(from)) b.put("events", { ...touch(e, ctx), [field]: swap(e[field]) });
  for (const p of ctx.snap.projects) if (p[field].includes(from)) b.put("projects", { ...touch(p, ctx), [field]: swap(p[field]) });
}

/**
 * Saves a label record into the right table. TypeScript can't tell which record type goes with `TABLE[kind]` on its
 * own, so this spells it out once instead of in every command.
 */
// Tutorial: `record as Category` is a type assertion: we promise TypeScript the record matches.
// It's safe here because `kind` decides both the table and the record we pass in.
// Tutorial: `record as Category` is a type assertion: we promise TypeScript the record matches.
// It's safe here because `kind` decides both the table and the record we pass in.
function putLabel(b: ChangeBuilder, kind: LabelKind, record: Category | Tag | TaskType): ChangeBuilder {
  if (kind === "category") return b.put("categories", record as Category);
  if (kind === "tag") return b.put("tags", record as Tag);
  return b.put("taskTypes", record as TaskType);
}

/** Finds a label (undefined when it's gone). */
function find(ctx: Ctx, kind: LabelKind, id: ID) {
  return labelsOf(ctx.snap, kind).find((x) => x.id === id);
}

// Tutorial: every command has the same shape: (ctx, args) => fail(...) or done(changes).
// ctx.snap is all the data, read-only. The command never writes; run() saves what it returns.
// Tutorial: every command has the same shape: (ctx, args) => fail(...) or done(changes).
// ctx.snap is all the data, read-only. The command never writes; run() saves what it returns.
export const renameLabel: Command<{ kind: LabelKind; id: ID; name: string }> = (ctx, { kind, id, name }) => {
  const label = find(ctx, kind, id);
  if (!label) return fail(`That ${WORD[kind]} no longer exists.`);
  // Checked against the others only, so changing just the capitals ("school" → "School") is allowed.
  const problem = checkName(name, labelsOf(ctx.snap, kind).filter((x) => x.id !== id), WORD[kind]);
  if (problem) return fail(problem, { name: problem });
  // Tutorial: { ...touch(label, ctx), name } copies the record (bumping updatedAt and rev) and
  // overrides one field. Records are never changed in place.
  // Tutorial: { ...touch(label, ctx), name } copies the record (bumping updatedAt and rev) and
  // overrides one field. Records are never changed in place.
  return done(putLabel(new ChangeBuilder(), kind, { ...touch(label, ctx), name: name.trim() }));
};

export const recolorCategory: Command<{ id: ID; color: CategoryColor }> = (ctx, { id, color }) => {
  const c = ctx.snap.categories.find((x) => x.id === id);
  if (!c) return fail("That category no longer exists.");
  if (!CATEGORY_COLORS.includes(color)) return fail("Choose one of the palette colours.");
  return done(new ChangeBuilder().put("categories", { ...touch(c, ctx), color }));
};

export const setLabelNotes: Command<{ kind: LabelKind; id: ID; notes: string }> = (ctx, { kind, id, notes }) => {
  const label = find(ctx, kind, id);
  if (!label) return fail(`That ${WORD[kind]} no longer exists.`);
  return done(putLabel(new ChangeBuilder(), kind, { ...touch(label, ctx), notes: notes.trim() || undefined }));
};

/**
 * Saves a new order for categories or tags: `ids` is the full list, top first. Task types have no order (they are
 * listed A–Z). Only records whose position changed are saved.
 */
// Tutorial: order is a number on each record (1, 2, 3...). Reordering rewrites those numbers.
// Tutorial: order is a number on each record (1, 2, 3...). Reordering rewrites those numbers.
export const reorderLabels: Command<{ kind: "category" | "tag"; ids: ID[] }> = (ctx, { kind, ids }) => {
  const list = kind === "category" ? ctx.snap.categories : ctx.snap.tags;
  if (ids.length !== list.length || !list.every((x) => ids.includes(x.id))) return fail("The list changed while you were sorting it. Try again.");
  const b = new ChangeBuilder();
  ids.forEach((id, i) => {
    const x = list.find((y) => y.id === id)!;
    if (x.order !== i + 1) putLabel(b, kind, { ...touch(x, ctx), order: i + 1 });
  });
  return done(b);
};

/** Moves everything from one label to another, then deletes the first. Its notes are added to the target's. */
export const mergeLabels: Command<{ kind: LabelKind; fromId: ID; intoId: ID }> = (ctx, { kind, fromId, intoId }) => {
  const from = find(ctx, kind, fromId);
  const into = find(ctx, kind, intoId);
  if (!from || !into) return fail(`That ${WORD[kind]} no longer exists.`);
  if (fromId === intoId) return fail(`Choose a different ${WORD[kind]} to merge into.`);
  const b = new ChangeBuilder();
  swapLabel(ctx, b, kind, fromId, intoId);
  if (from.notes) putLabel(b, kind, { ...touch(into, ctx), notes: [into.notes, from.notes].filter(Boolean).join("\n\n") });
  b.del(TABLE[kind], fromId);
  return done(b);
};

/** Deletes a label and takes it off everything that used it. Nothing else about those records changes. */
export const deleteLabel: Command<{ kind: LabelKind; id: ID }> = (ctx, { kind, id }) => {
  if (!find(ctx, kind, id)) return fail(`That ${WORD[kind]} no longer exists.`);
  const b = new ChangeBuilder();
  swapLabel(ctx, b, kind, id, null);
  b.del(TABLE[kind], id);
  return done(b);
};

/** Puts back a label deleted a moment ago while nothing used it (the Undo in the notice). */
// Tutorial: used by the Undo button. It puts the exact old record back (same id, same colour).
// Tutorial: used by the Undo button. It puts the exact old record back (same id, same colour).
export const restoreLabel: Command<{ kind: LabelKind; record: Category | Tag | TaskType }> = (ctx, { kind, record }) => {
  if (idTaken(ctx.snap, record.id)) return fail("It's already back.");
  const problem = checkName(record.name, labelsOf(ctx.snap, kind), WORD[kind]);
  if (problem) return fail(problem);
  return done(putLabel(new ChangeBuilder(), kind, record));
};
```

**How it connects:**
- `labelsOf` and `labelUses` are plain helper functions (not commands). The page uses `labelUses` to show
  "9 tasks · 1 event" on each card.
- `checkName` and `idTaken` were already in this file (used by `createCategory` and the others). Reusing them keeps
  the name rules (not empty, at most 40 characters, no duplicates) identical everywhere.
- Merge and delete both go through `swapLabel`, so a label is taken off tasks, events **and** projects the same way.

### 2b. Broken links

Your old events point at categories that no longer exist (that was the None-filter bug). The Data panel offers to
tidy them up. Open `src/core/commands/data.ts`, add `touch` to the import from `"../command"`:

```ts
import { done, fail, todayOf, touch, type Command } from "../command";
```

and add this at the end of the file:

```ts
// src/core/commands/data.ts (add at the end of the file)
/** Which label ids exist, for spotting links to deleted ones. */
// Tutorial: a Set answers "is this id in here?" quickly with .has(id).
// Tutorial: a Set answers "is this id in here?" quickly with .has(id).
function labelIds(s: Snapshot) {
  return { cats: new Set(s.categories.map((c) => c.id)), tags: new Set(s.tags.map((t) => t.id)), types: new Set(s.taskTypes.map((t) => t.id)) };
}

/**
 * The same record with links to missing categories and tags removed, or null when it had none.
 * (Tasks also lose a missing task type; see cleanTask.)
 */
// Tutorial: <R extends ...> is a generic. It works for any record that has categoryIds and tagIds
// (tasks, events, projects) and gives back the same type it was given.
// Tutorial: <R extends ...> is a generic. It works for any record that has categoryIds and tagIds
// (tasks, events, projects) and gives back the same type it was given.
function cleanLinks<R extends { categoryIds: string[]; tagIds: string[] }>(r: R, ids: ReturnType<typeof labelIds>): R | null {
  const categoryIds = r.categoryIds.filter((id) => ids.cats.has(id));
  const tagIds = r.tagIds.filter((id) => ids.tags.has(id));
  if (categoryIds.length === r.categoryIds.length && tagIds.length === r.tagIds.length) return null;
  return { ...r, categoryIds, tagIds };
}
function cleanTask(t: Task, ids: ReturnType<typeof labelIds>): Task | null {
  const typeGone = t.typeId !== undefined && !ids.types.has(t.typeId);
  const cleaned = cleanLinks(t, ids);
  if (!typeGone) return cleaned;
  return { ...(cleaned ?? t), typeId: undefined };
}

/**
 * Tasks, events and projects that point at categories, tags or task types that no longer exist (left over from
 * older data). The app already shows those as missing; Settings counts them and offers to tidy them up.
 */
export function brokenLinks(s: Snapshot): { tasks: number; events: number; projects: number } {
  const ids = labelIds(s);
  return {
    tasks: s.tasks.filter((t) => cleanTask(t, ids)).length,
    events: s.events.filter((e) => cleanLinks(e, ids)).length,
    projects: s.projects.filter((p) => cleanLinks(p, ids)).length,
  };
}

/** Removes every link to a missing category, tag or task type. Nothing else about the records changes. */
// Tutorial: Command<void> means it takes no arguments; call it with dispatch(removeBrokenLinks, undefined).
// Tutorial: Command<void> means it takes no arguments; call it with dispatch(removeBrokenLinks, undefined).
export const removeBrokenLinks: Command<void> = (ctx) => {
  const ids = labelIds(ctx.snap);
  const b = new ChangeBuilder();
  for (const t of ctx.snap.tasks) {
    const fixed = cleanTask(t, ids);
    if (fixed) b.put("tasks", touch(fixed, ctx));
  }
  for (const e of ctx.snap.events) {
    const fixed = cleanLinks(e, ids);
    if (fixed) b.put("events", touch(fixed, ctx));
  }
  for (const p of ctx.snap.projects) {
    const fixed = cleanLinks(p, ids);
    if (fixed) b.put("projects", touch(fixed, ctx));
  }
  return done(b);
};
```

**Why two functions?** `brokenLinks` only *counts* (the panel uses it to decide whether to show the row at all);
`removeBrokenLinks` is the command that *changes* data. Counting and changing are kept apart so counting can never
change anything by accident.

---

## Step 3: Test the commands

Tests prove the commands do what you think, without clicking through the app. They run in a fake database in
memory, in about a second.

Create `tests/core/settings.test.ts`:

```ts
// tests/core/settings.test.ts
import { describe, expect, it } from "vitest";
import { brokenLinks, removeBrokenLinks } from "../../src/core/commands/data";
import { createCategory, createTag, createTaskType, deleteLabel, labelUses, mergeLabels, recolorCategory, renameLabel, reorderLabels, restoreLabel, setLabelNotes } from "../../src/core/commands/labels";
import { updateSettings } from "../../src/core/commands/settings";
import type { CalendarEvent } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { err, ok, task } from "./helpers";

const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1 };
const event = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date: "2026-12-01", startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});

/** Two categories, two tags, two types, and some tasks and events using them. */
function labelled(): Snapshot {
  let s = emptySnapshot();
  s = ok(s, createCategory, { id: "school", name: "School" });
  s = ok(s, createCategory, { id: "work", name: "Work" });
  s = ok(s, createTag, { id: "reading", name: "Reading" });
  s = ok(s, createTag, { id: "lab", name: "Lab" });
  s = ok(s, createTaskType, { id: "essay", name: "Essay" });
  s = ok(s, createTaskType, { id: "report", name: "Report" });
  return {
    ...s,
    tasks: [
      task("a", { categoryIds: ["school"], tagIds: ["reading"], typeId: "essay" }),
      task("b", { categoryIds: ["school", "work"], tagIds: ["reading", "lab"] }),
    ],
    events: [event("lecture", { categoryIds: ["school"], tagIds: ["lab"] })],
  };
}

describe("managing labels", () => {
  it("counts where a label is used", () => {
    const s = labelled();
    expect(labelUses(s, "category", "school")).toEqual({ tasks: 2, events: 1, projects: 0 });
    expect(labelUses(s, "type", "essay")).toEqual({ tasks: 1, events: 0, projects: 0 });
  });
  it("renames, allowing a change of capitals but not another label's name", () => {
    const s = labelled();
    expect(ok(s, renameLabel, { kind: "category", id: "school", name: "SCHOOL" }).categories[0].name).toBe("SCHOOL");
    expect(err(s, renameLabel, { kind: "category", id: "school", name: "work" }).fields?.name).toMatch(/already a category/);
  });
  it("recolours categories from the palette only", () => {
    const s = labelled();
    expect(ok(s, recolorCategory, { id: "work", color: "plum" }).categories[1].color).toBe("plum");
    expect(err(s, recolorCategory, { id: "work", color: "neon" as never }).error).toMatch(/palette/);
  });
  it("keeps notes, and clears them when emptied", () => {
    let s = ok(labelled(), setLabelNotes, { kind: "tag", id: "lab", notes: " Bring goggles " });
    expect(s.tags[1].notes).toBe("Bring goggles");
    s = ok(s, setLabelNotes, { kind: "tag", id: "lab", notes: "  " });
    expect(s.tags[1].notes).toBeUndefined();
  });
  it("reorders, refusing a list that doesn't match", () => {
    const s = ok(labelled(), reorderLabels, { kind: "tag", ids: ["lab", "reading"] });
    expect([...s.tags].sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual(["lab", "reading"]);
    expect(err(s, reorderLabels, { kind: "tag", ids: ["lab"] }).error).toMatch(/changed/);
  });
  it("merges: everything moves over, no doubles, and the old one goes", () => {
    const s = ok(labelled(), mergeLabels, { kind: "category", fromId: "work", intoId: "school" });
    expect(s.categories.map((c) => c.id)).toEqual(["school"]);
    expect(s.tasks.find((t) => t.id === "b")!.categoryIds).toEqual(["school"]); // had both: just loses Work
    const types = ok(labelled(), mergeLabels, { kind: "type", fromId: "essay", intoId: "report" });
    expect(types.tasks.find((t) => t.id === "a")!.typeId).toBe("report");
    expect(err(labelled(), mergeLabels, { kind: "tag", fromId: "lab", intoId: "lab" }).error).toMatch(/different/);
  });
  it("deletes: takes the label off everything that had it", () => {
    const s = ok(labelled(), deleteLabel, { kind: "tag", id: "lab" });
    expect(s.tags.map((t) => t.id)).toEqual(["reading"]);
    expect(s.tasks.find((t) => t.id === "b")!.tagIds).toEqual(["reading"]);
    expect(s.events[0].tagIds).toEqual([]);
    expect(ok(labelled(), deleteLabel, { kind: "type", id: "essay" }).tasks[0].typeId).toBeUndefined();
  });
  it("puts back a label deleted by mistake", () => {
    const s = labelled();
    const gone = ok(s, deleteLabel, { kind: "type", id: "report" });
    expect(ok(gone, restoreLabel, { kind: "type", record: s.taskTypes[1] }).taskTypes.map((t) => t.id)).toEqual(["essay", "report"]);
  });
});

describe("broken links", () => {
  it("finds and removes links to labels that no longer exist", () => {
    const s: Snapshot = { ...labelled(), events: [event("old", { categoryIds: ["deleted", "school"] })], tasks: [task("t", { typeId: "gone" }), task("fine", { categoryIds: ["school"] })] };
    expect(brokenLinks(s)).toEqual({ tasks: 1, events: 1, projects: 0 });
    const fixed = ok(s, removeBrokenLinks, undefined);
    expect(brokenLinks(fixed)).toEqual({ tasks: 0, events: 0, projects: 0 });
    expect(fixed.events[0].categoryIds).toEqual(["school"]);
    expect(fixed.tasks.find((t) => t.id === "fine")!.rev).toBe(1); // untouched
  });
});

describe("settings", () => {
  it("keeps the day end between midnight and noon", () => {
    expect(ok(emptySnapshot(), updateSettings, { dayEndMinute: 0 }).settings.dayEndMinute).toBe(0);
    expect(err(emptySnapshot(), updateSettings, { dayEndMinute: 13 * 60 }).fields?.dayEndMinute).toBeTruthy();
  });
});
```

**How these tests work:**
- `ok(snapshot, command, args)` runs a command and gives back the new snapshot. The test fails if the command fails.
- `err(snapshot, command, args)` expects the command to fail and gives back the failure, so you can check its message.
- `task(...)` from `helpers.ts` makes a test task with sensible defaults.
- `expect(x).toEqual(y)` checks that two values are the same.

Run just this file:

```powershell
npx vitest run tests/core/settings.test.ts
```

You should see `10 passed`. **Try breaking one on purpose:** in `deleteLabel`, comment out the `swapLabel(...)` line
and run the test again. The "deletes" test fails, and the message tells you which value was wrong. Put the line back.

---

## Step 4: View helpers: what the page shows

`view.ts` answers "what should the screen show?" from the data: labels in the right order, "9 tasks · 1 event", and
everything the details panel needs (the four numbers and the Coming up list). It's plain TypeScript with no React,
so it can be tested like the commands.

Create `src/features/settings/view.ts`:

```ts
// src/features/settings/view.ts
/**
 * What the Settings page shows, worked out from the snapshot. Pure functions (no React, no database), so they can
 * be tested on their own in tests/features/settingsView.test.ts.
 */
import { labelsOf, type LabelKind } from "@/core/commands/labels";
import { sessionsOf, spentMinutes } from "@/core/derive";
import type { Category, DateKey, ID, Tag, Task, TaskType } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { comingUp, isCurrent } from "@/features/events/view";
import { plural } from "@/ui/format";

export type Label = Category | Tag | TaskType;

/** The words for each kind of label, used in headings, buttons and messages. */
// Tutorial: Record<LabelKind, ...> means "an object with exactly one entry per LabelKind".
// Forget one and TypeScript tells you.
// Tutorial: Record<LabelKind, ...> means "an object with exactly one entry per LabelKind".
// Forget one and TypeScript tells you.
export const KIND_WORDS: Record<LabelKind, { one: string; many: string }> = {
  category: { one: "category", many: "Categories" },
  tag: { one: "tag", many: "Tags" },
  type: { one: "task type", many: "Task types" },
};

/** Categories and tags in the order the user set; task types A–Z (they have no order of their own). */
// Tutorial: [...list] copies the array first, because .sort() changes the array it's called on
// and the snapshot must never be changed.
// Tutorial: [...list] copies the array first, because .sort() changes the array it's called on
// and the snapshot must never be changed.
export function sortedLabels(snap: Snapshot, kind: LabelKind): Label[] {
  const list = [...labelsOf(snap, kind)];
  if (kind === "type") return list.sort((a, b) => a.name.localeCompare(b.name));
  return list.sort((a, b) => (a as Category | Tag).order - (b as Category | Tag).order);
}

/** "9 tasks · 1 event", or "Not used". */
export function usesText(uses: { tasks: number; events: number; projects: number }): string {
  const parts = [uses.tasks && plural(uses.tasks, "task"), uses.events && plural(uses.events, "event"), uses.projects && plural(uses.projects, "project")].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not used";
}

/** One line of the "Coming up" list in the details panel. */
export interface UpcomingItem { key: string; date: DateKey; kind: "Task" | "Event"; title: string; overdue: boolean }

export interface LabelDetail {
  stats: { label: string; value: string | null }[]; // null shows as "—"
  upcoming: UpcomingItem[];
  /** How many there are in all (the list shows at most UPCOMING_MAX). */
  upcomingTotal: number;
}

export const UPCOMING_MAX = 8;

const hasLabel = (kind: LabelKind, id: ID) => (r: { categoryIds: string[]; tagIds: string[]; typeId?: string }) =>
  kind === "type" ? r.typeId === id : (kind === "category" ? r.categoryIds : r.tagIds).includes(id);

const completed = (t: Task) => t.closed?.kind === "completed";

/** "3 h 2", "48 min". */
function shortDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? (m ? `${h} h ${m}` : `${h} h`) : `${m} min`;
}

/**
 * Everything the details panel needs for one label.
 * Categories and tags: open tasks, tasks done, upcoming events, past events.
 * Task types (events have no type): open tasks, tasks done, average time worked and sessions per finished task.
 */
// Tutorial: this is the "brain" of the details panel. The component just draws what this returns,
// which is why it can be tested without a browser (tests/features/settingsView.test.ts).
// Tutorial: this is the "brain" of the details panel. The component just draws what this returns,
// which is why it can be tested without a browser (tests/features/settingsView.test.ts).
export function labelDetail(snap: Snapshot, kind: LabelKind, id: ID, today: DateKey, nowMinute: number): LabelDetail {
  const mine = hasLabel(kind, id);
  const tasks = snap.tasks.filter(mine);
  const open = tasks.filter((t) => !t.closed);
  const done = tasks.filter(completed);
  const events = kind === "type" ? [] : snap.events.filter(mine);
  const upcomingEvents = events.filter((e) => isCurrent(e, today));

  let stats: LabelDetail["stats"];
  if (kind === "type") {
    // Real time worked: signed-off minutes of finished sessions. A session counts if any time was worked on it.
    const minutes = done.map((t) => spentMinutes(sessionsOf(t.id, snap.sessions)));
    const sessions = done.map((t) => sessionsOf(t.id, snap.sessions).filter((x) => (x.closed ? x.closed.minutes : x.workedMinutes) > 0).length);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    stats = [
      { label: "Open tasks", value: String(open.length) },
      { label: "Tasks done", value: String(done.length) },
      { label: "Average time", value: done.length ? shortDuration(mean(minutes)) : null },
      { label: "Sessions per task", value: done.length ? mean(sessions).toFixed(1) : null },
    ];
  } else {
    stats = [
      { label: "Open tasks", value: String(open.length) },
      { label: "Tasks done", value: String(done.length) },
      { label: "Upcoming events", value: String(upcomingEvents.length) },
      { label: "Past events", value: String(events.length - upcomingEvents.length) },
    ];
  }

  const items: UpcomingItem[] = [
    ...open.map((t) => ({ key: `t-${t.id}`, date: t.dueDate, kind: "Task" as const, title: t.title, overdue: t.dueDate < today })),
    ...upcomingEvents.flatMap((e) => {
      const next = comingUp(e, today, nowMinute, 1)[0];
      return next ? [{ key: `e-${e.id}`, date: next, kind: "Event" as const, title: e.title, overdue: false }] : [];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));

  return { stats, upcoming: items.slice(0, UPCOMING_MAX), upcomingTotal: items.length };
}
```

**How it connects:**
- `comingUp` and `isCurrent` come from the Events page's `view.ts`. Reusing them means "upcoming" means the same
  thing on both pages.
- `spentMinutes` and `sessionsOf` come from `core/derive.ts`, the same functions the task panel uses for time worked.
- The details panel (step 12) calls `labelDetail(...)` and just draws the result.

Now its test. Create `tests/features/settingsView.test.ts`:

```ts
// tests/features/settingsView.test.ts
import { describe, expect, it } from "vitest";
import type { CalendarEvent, Category } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { labelDetail, sortedLabels, usesText } from "../../src/features/settings/view";
import { session, task } from "../core/helpers";

const today = "2026-12-03";
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const cat = (id: string, order: number): Category => ({ id, ...stamp, name: id, color: "slate", order });
const event = (id: string, extra: Partial<CalendarEvent>): CalendarEvent => ({
  id, ...stamp, title: id, date: today, startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const closed = (day: string) => ({ at: "", day, kind: "completed" as const });

describe("settings view", () => {
  it("sorts categories by their order and task types A–Z", () => {
    const s: Snapshot = { ...emptySnapshot(), categories: [cat("b", 2), cat("a", 1)], taskTypes: [{ id: "z", ...stamp, name: "Zebra" }, { id: "y", ...stamp, name: "Apple" }] };
    expect(sortedLabels(s, "category").map((c) => c.id)).toEqual(["a", "b"]);
    expect(sortedLabels(s, "type").map((c) => c.id)).toEqual(["y", "z"]);
  });
  it("describes how much a label is used", () => {
    expect(usesText({ tasks: 9, events: 1, projects: 0 })).toBe("9 tasks · 1 event");
    expect(usesText({ tasks: 0, events: 0, projects: 0 })).toBe("Not used");
  });
  it("counts open, done, upcoming and past for a category, and lists what's coming up", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      categories: [cat("school", 1)],
      tasks: [
        task("late", { title: "Late essay", dueDate: "2026-12-01", categoryIds: ["school"] }),
        task("soon", { title: "Report", dueDate: "2026-12-05", categoryIds: ["school"] }),
        task("done", { categoryIds: ["school"], closed: closed("2026-11-28") }),
      ],
      events: [event("lecture", { date: "2026-11-05", recurrence: "weekly", categoryIds: ["school"] }), event("old", { date: "2026-11-01", categoryIds: ["school"] })],
    };
    const d = labelDetail(s, "category", "school", today, 0);
    expect(d.stats.map((x) => x.value)).toEqual(["2", "1", "1", "1"]);
    expect(d.upcoming.map((x) => [x.title, x.date, x.overdue])).toEqual([["Late essay", "2026-12-01", true], ["lecture", "2026-12-03", false], ["Report", "2026-12-05", false]]);
  });
  it("gives task types average time and sessions per finished task", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("a", { typeId: "lab", closed: closed("2026-11-20") }), task("b", { typeId: "lab", closed: closed("2026-11-25") })],
      sessions: [
        session("a1", "a", 1, { closed: { at: "", day: "2026-11-20", minutes: 60, by: "user" } }),
        session("a2", "a", 2, { closed: { at: "", day: "2026-11-20", minutes: 60, by: "user" } }),
        session("b1", "b", 1, { closed: { at: "", day: "2026-11-25", minutes: 62, by: "user" } }),
        session("b2", "b", 2, { closed: { at: "", day: "2026-11-25", minutes: 0, by: "task" } }), // dropped, not worked
      ],
    };
    expect(labelDetail(s, "type", "lab", today, 0).stats.map((x) => x.value)).toEqual(["0", "2", "1 h 31", "1.5"]);
    expect(labelDetail(emptySnapshot(), "type", "lab", today, 0).stats.map((x) => x.value)).toEqual(["0", "0", null, null]);
  });
});
```

```powershell
npx vitest run tests/features/settingsView.test.ts
```

You should see `4 passed`.

---

## Step 5: The route and the menu

Next.js turns folders into URLs: `src/app/(v2)/settings/page.tsx` becomes **/settings**. The `(v2)` in brackets is a
*route group*: it shares the new layout (the Shell with the top bar and menu) without appearing in the URL.

Create `src/app/(v2)/settings/page.tsx`:

```tsx
// src/app/(v2)/settings/page.tsx
import SettingsPage from "@/features/settings/SettingsPage";

// Tutorial: the browser tab title for this page.
export const metadata = { title: "Settings · Aoi" };

// Tutorial: route files stay tiny. All the real work is in src/features/settings/, next to its view.ts and styles.
export default function Page() {
  return <SettingsPage />;
}
```

`@/` is a shortcut for `src/` (set in `tsconfig.json`), so imports don't need `../../../`.

Then open `src/ui/Shell.tsx` and find the menu list (`const NAV`). Mark Settings as built:

```ts
  { label: "Settings", href: "/settings", icon: "settings", built: true },
```

**See it early:** so you can watch the page grow, create a placeholder `src/features/settings/SettingsPage.tsx` for
now (you'll replace it completely in step 13):

```tsx
"use client";
// Tutorial: "use client" means this component runs in the browser. Every page component needs it, because it
// reads the database (which only exists in the browser) and responds to clicks.

export default function SettingsPage() {
  return <h1>Settings</h1>;
}
```

Open the menu in the app and pick Settings. You should see the heading inside the normal top bar.

---

## Step 6: The stylesheet

Styles live in a **CSS Module**: `settings.module.css`. Each class name is made unique when the app is built, so
`.row` here never clashes with `.row` on the Tasks page. In a component you import it as `s` and write
`className={s.row}`.

The colours, fonts and timings (`var(--panel)`, `var(--display)`, `var(--fast)`...) are design tokens from
`src/ui/design.css`, shared by every page. Use them instead of raw colours, and light and dark mode both work
automatically.

Create `src/features/settings/settings.module.css`:

```css
// src/features/settings/settings.module.css
/*
 * Settings page. Like every page, its normal layout fits the window with no page scroll:
 * two panels on the left (General, Data), Labels on the right, and only the label list scrolls.
 * The height is the window minus the top bar (56px), the page's top padding (12px) and bottom padding (24px).
 */
.page { display: flex; flex-direction: column; height: calc(100dvh - 56px - 12px - 24px); min-height: 0; }
.toolbar { flex: none; display: flex; align-items: baseline; gap: 14px; margin: 4px 0 12px; }
.pageTitle { font: 600 28px/1 var(--display); letter-spacing: 0.12em; text-transform: uppercase; }
.hint { font: 500 13px/1 var(--display); letter-spacing: 0.06em; color: var(--ink2); }

.grid {
  flex: 1; min-height: 0; display: grid; gap: 14px;
  grid-template-columns: 450px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas: "general labels" "data labels";
  transition: margin-right var(--slow) var(--ease);
}
/* Leave room for the details panel on wide screens, so the list stays usable behind it. */
.withPanel { margin-right: 420px; }
/* Narrow windows stack the panels; then the page scrolls (allowed when stacked). */
@media (max-width: 1100px) {
  .page { height: auto; }
  .grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; grid-template-areas: "general" "data" "labels"; }
  .withPanel { margin-right: 0; }
}

/* ---------- General ---------- */
.setting { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 6px 14px; align-items: start; padding: 10px 0; border-top: 1px solid var(--line); }
.setting:first-of-type { border-top: 0; }
.name { padding-top: 10px; font: 600 11px/1 var(--display); letter-spacing: 0.12em; text-transform: uppercase; color: var(--ink2); }
.control { display: grid; gap: 6px; min-width: 0; }
.time { width: 110px; }
.help { margin: 0; font-size: 12px; line-height: 1.4; color: var(--ink2); }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }

/* Toggle chip: pressed = dark. Same look as the Events page's chips. */
.chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 10px; border: 0;
  background: var(--sunk); color: var(--ink2); font: 600 12px/1 var(--display); letter-spacing: 0.08em; text-transform: uppercase;
  cursor: pointer; white-space: nowrap; transition: background-color var(--fast), color var(--fast);
}
.chip:hover { color: var(--ink); background: var(--hov); }
.chip[aria-pressed="true"] { background: var(--block); color: var(--onblock); }
.chip:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--blue); }

/* ---------- Data ---------- */
.dataRow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
.dataRow:first-of-type { border-top: 0; }
.dataRow b { font: 600 13px/1.2 var(--display); letter-spacing: 0.08em; text-transform: uppercase; }
.dataRow .help { grid-column: 1; }
.warn { box-shadow: inset 2px 0 0 var(--orange); padding-left: 10px; }
.counts { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; font-size: 13px; }
.counts li { display: flex; justify-content: space-between; padding: 5px 8px; background: var(--sunk); }
.counts b { font: 600 13px/1 var(--display); }

/* ---------- Labels ---------- */
.tabs { width: 460px; max-width: 100%; }
.list { flex: 1; min-height: 0; overflow: auto; padding-right: 4px; display: flex; flex-direction: column; gap: 6px; }
.empty { color: var(--ink2); font-size: 13px; padding: 6px 2px; }

/*
 * A label card. The whole card is a button (.open, stretched underneath); the small controls sit above it.
 * Columns: grip, colour (categories only), name, how much it's used, buttons. The name keeps its full width and
 * the usage text gives way first (cut short with …) when the details panel squeezes the list.
 */
.row {
  --c: 8px;
  position: relative; flex: none; display: grid; align-items: center; gap: 10px; min-height: 46px; padding: 4px 8px 4px 6px;
  grid-template-columns: 22px 26px minmax(110px, max-content) minmax(0, 1fr) auto;
  background: var(--sunk);
  clip-path: polygon(var(--c) 0, 100% 0, 100% calc(100% - var(--c)), calc(100% - var(--c)) 100%, 0 100%, 0 var(--c));
  transition: background-color var(--fast), opacity var(--fast);
}
.noColor { grid-template-columns: 22px minmax(110px, max-content) minmax(0, 1fr) auto; }
.row:hover, .selected { background: var(--hov); }
.selected { box-shadow: inset 3px 0 0 var(--blue); }
.row > * { position: relative; z-index: 1; }
.row > .open { position: absolute; inset: 0; z-index: 0; border: 0; padding: 0; background: none; cursor: pointer; }
.open:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--blue); }
.dragging { opacity: 0.35; }
.dropTarget { box-shadow: inset 0 2px 0 var(--blue); }
.grip { width: 10px; height: 16px; margin: auto; background-image: radial-gradient(var(--ink2) 1.4px, transparent 1.6px); background-size: 5px 5px; cursor: grab; }
.label { min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.uses { min-width: 0; text-align: right; font-size: 12px; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.unused { font-style: italic; }
.rowButtons { display: flex; gap: 4px; opacity: 0.55; transition: opacity var(--fast); }
.row:hover .rowButtons, .row:focus-within .rowButtons { opacity: 1; }
.add { display: flex; gap: 6px; align-items: flex-start; }
.add > :first-child { flex: 1; }

/* Colour button and palette (a popover: it opens in the browser's top layer, so the card's clipping can't cut it). */
.swatch { width: 26px; height: 26px; display: grid; place-items: center; border: 0; padding: 0; background: none; cursor: pointer; }
.swatch:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--blue); }
.palette {
  --c: 8px;
  position: fixed; inset: auto; margin: 0; width: 220px; padding: 10px; border: 0;
  display: none; grid-template-columns: repeat(4, 1fr); gap: 6px;
  background: var(--panel); color: var(--ink); box-shadow: var(--lift);
  clip-path: polygon(var(--c) 0, 100% 0, 100% calc(100% - var(--c)), calc(100% - var(--c)) 100%, 0 100%, 0 var(--c));
}
.palette:popover-open { display: grid; animation: pop var(--mid) var(--ease) both; }
@keyframes pop { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.paletteTitle { grid-column: 1 / -1; font: 600 10px/1 var(--display); letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink2); }
.color { display: grid; justify-items: center; gap: 4px; padding: 6px 2px; border: 0; background: var(--sunk); color: var(--ink2); font: 500 9.5px/1 var(--display); letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
.color:hover { background: var(--hov); }
.color[aria-pressed="true"] { background: var(--block); color: var(--onblock); }
.color:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--blue); }
.big { width: 16px; height: 16px; }

/* ---------- Details panel ---------- */
.kind { display: flex; align-items: center; gap: 8px; font: 600 11px/1 var(--display); letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink2); }
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.stat { display: grid; gap: 4px; padding: 8px 10px; background: var(--sunk); }
.stat b { font: 600 22px/1 var(--display); font-variant-numeric: tabular-nums; text-shadow: var(--num-shadow); }
.stat small { font: 600 9px/1 var(--display); letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink2); }
.noValue b { color: var(--ink2); text-shadow: none; }
.upcoming { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.upcoming li { display: grid; grid-template-columns: 82px 54px minmax(0, 1fr); align-items: center; gap: 8px; padding: 7px 10px; background: var(--sunk); font-size: 13px; }
.upcoming b { font: 600 12.5px/1 var(--display); letter-spacing: 0.06em; text-transform: uppercase; }
.upcoming .late { color: var(--red); }
.upcoming li > :last-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rename { display: flex; gap: 6px; align-items: flex-start; }
.rename > :first-child { flex: 1; }
.panelActions { margin-top: auto; display: flex; gap: 6px; }
.panelActions > * { flex: 1; }
.targets { display: flex; gap: 6px; flex-wrap: wrap; }
```

**Things to notice:**
- **Fit the window:** `.page` is exactly the window height minus the top bar and padding, `.grid` takes the rest
  (`flex: 1; min-height: 0`), and only `.list` scrolls (`overflow: auto`). That's how every page meets the rule "no
  page scroll in the normal layout".
- **Grid areas:** `grid-template-areas: "general labels" "data labels"` draws the layout as a picture. Each panel
  says which area it goes in with `style={{ gridArea: "general" }}`.
- **Stretched button:** `.row > .open` is an invisible button covering the whole card, and the other controls sit
  above it with `z-index: 1`. That's how "click anywhere on the card" works while the small buttons still work.
- **Cut corners:** the `clip-path: polygon(...)` lines are how every box in Aoi gets its chamfered corners.

---

## Step 7: Two small shared additions

These go in `src/ui/`, because other pages can use them too.

### 7a. Up and down icons

Open `src/ui/icons.tsx`. In `PATHS`, after `right`, add:

```ts
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
```

Icons are SVG paths on a 24×24 grid: `M6 15` moves the pen to (6, 15), `l6-6` draws a line 6 right and 6 up, and so on.
Now `<Button icon="up" />` works anywhere.

### 7b. An Undo button on the Toast

Deleting an unused label shows "School deleted." with **Undo**. The `Toast` (the notice at the bottom) needs an
optional button. Open `src/ui/parts.tsx` and replace the whole `Toast` function with:

```tsx
/**
 * A short notice at the bottom of the screen that disappears by itself. Errors use the red tone.
 * With `action` it gets a small button (like Undo) and stays up a little longer.
 */
export function Toast({ message, tone = "info", action, onDone }: { message: string; tone?: "info" | "error"; action?: { label: string; onClick: () => void }; onDone: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onDone, tone === "error" || action ? 5000 : 2800);
    return () => window.clearTimeout(id);
  }, [message, tone, action, onDone]);
  return (
    <div className={cx(s.toast, tone === "error" && s.toastError)} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" && <Icon name="alert" size={16} />}
      {message}
      {/* Tutorial: `action?` is optional, so every existing <Toast> keeps working without it. */}
      {action && (
        <button type="button" className={s.toastAction} onClick={() => { action.onClick(); onDone(); }}>{action.label}</button>
      )}
    </div>
  );
}
```

And in `src/ui/ui.module.css`, under the `.toastError` line, add its style:

```css
.toastAction { margin-left: 12px; padding: 2px 4px; border: 0; background: none; color: inherit; font: 600 12px/1 var(--display); letter-spacing: 0.1em; text-transform: uppercase; text-decoration: underline; cursor: pointer; }
.toastAction:focus-visible { outline: 2px solid currentColor; }
```

**Why change a shared part instead of making a new one?** Adding an *optional* prop keeps one Toast for the whole
app. Everything that already uses it is unaffected, and the next page that needs an Undo gets it for free.

---

## Step 8: The General panel

The first real component. It shows the four settings and saves each change at once with the existing
`updateSettings` command (in `src/core/commands/settings.ts`), the same command the moon button in the top bar uses.
That's why changing the theme here and in the top bar always agree.

Create `src/features/settings/GeneralPanel.tsx`:

```tsx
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
// Tutorial: a small component used only in this file. The <T ...> lets the same component work
// for strings (theme), numbers (week start) and true/false (sounds).
// Tutorial: a small component used only in this file. The <T ...> lets the same component work
// for strings (theme), numbers (week start) and true/false (sounds).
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
  // Tutorial: useState gives a value and a function to change it. Changing it re-draws the component.
  // We keep the typed text here (not in the database) until it is valid.
  // Tutorial: useState gives a value and a function to change it. Changing it re-draws the component.
  // We keep the typed text here (not in the database) until it is valid.
  const [dayText, setDayText] = useState(hm(settings.dayEndMinute));
  const [dayError, setDayError] = useState<string>();

  // Tutorial: async/await: dispatch(...) returns a Promise (a result that arrives later). await waits for it.
  // Tutorial: async/await: dispatch(...) returns a Promise (a result that arrives later). await waits for it.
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

  // Tutorial: gridArea must match a name in .grid's grid-template-areas in settings.module.css.
  // Tutorial: gridArea must match a name in .grid's grid-template-areas in settings.module.css.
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
```

**Things to notice:**
- **Props:** `{ settings, onNotice }` are the component's inputs. The page passes them in (step 13). `onNotice` is
  a function the panel calls to show a message; the page decides how to show it.
- **Reusing pickers:** the day-end box is the same `TimeInput` the Events form uses, so "17:30", "1730" and "5:30pm"
  all work and the look matches. (Design rule: no browser-default controls.)
- **Labels and screen readers:** `htmlFor="day-end"` ties the label to the box with `id="day-end"`, and
  `aria-describedby` points at the help or error text, so a screen reader reads them together.

---

## Step 9: The Data panel

Create `src/features/settings/DataPanel.tsx`:

```tsx
// src/features/settings/DataPanel.tsx
"use client";
import { useState } from "react";
import { brokenLinks, clearAllData, isEmptyData, loadDemoData, removeBrokenLinks } from "@/core/commands/data";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { plural } from "@/ui/format";
import { Button, Dialog, Field, Panel, formStyles } from "@/ui/parts";
import s from "./settings.module.css";

type Notice = (message: string, tone?: "info" | "error") => void;

/** Tidying up broken links, loading demo data into an empty Aoi, and clearing everything. */
export default function DataPanel({ snap, onNotice }: { snap: Snapshot; onNotice: Notice }) {
  const dispatch = useDispatch();
  const [clearing, setClearing] = useState(false);
  // Tutorial: no useState needed here: these are worked out from the snapshot on every render,
  // so they're always up to date.
  // Tutorial: no useState needed here: these are worked out from the snapshot on every render,
  // so they're always up to date.
  const broken = brokenLinks(snap);
  const brokenTotal = broken.tasks + broken.events + broken.projects;
  const empty = isEmptyData(snap);

  const fixLinks = async () => {
    const r = await dispatch(removeBrokenLinks, undefined);
    onNotice(r.ok ? "Broken links removed." : r.error, r.ok ? "info" : "error");
  };
  const loadDemo = async () => {
    const r = await dispatch(loadDemoData, undefined);
    onNotice(r.ok ? "Demo data loaded." : r.error, r.ok ? "info" : "error");
  };

  // Only the parts that have something in them, e.g. "2 events and 1 task".
  const brokenWords = [broken.tasks && plural(broken.tasks, "task"), broken.events && plural(broken.events, "event"), broken.projects && plural(broken.projects, "project")].filter(Boolean).join(" and ");

  return (
    <Panel title="Data" id="settings-data" code="03 / DATA" style={{ gridArea: "data" }} guide="settings-data">
      {/* Tutorial: `condition && (<jsx>)` shows the JSX only when the condition is true. */}
      {/* Tutorial: `condition && (<jsx>)` shows the JSX only when the condition is true. */}
      {brokenTotal > 0 && (
        <div className={`${s.dataRow} ${s.warn}`}>
          <b>Broken links</b>
          <Button size="small" onClick={() => void fixLinks()}>Remove them</Button>
          <p className={s.help}>{brokenWords} {brokenTotal === 1 ? "points" : "point"} at categories, tags or task types that no longer exist. They already show as having none; this tidies them up for good.</p>
        </div>
      )}
      <div className={s.dataRow}>
        <b>Demo data</b>
        <Button size="small" disabled={!empty} onClick={() => void loadDemo()}>Load demo data</Button>
        <p className={s.help}>{empty ? "Sample tasks, events and reminders to look around with. Clear them again any time." : "Only into an empty Aoi. Clear your data first."}</p>
      </div>
      <div className={s.dataRow}>
        <b>Clear all data</b>
        <Button size="small" variant="danger" disabled={empty} onClick={() => setClearing(true)}>Clear…</Button>
        <p className={s.help}>Deletes every task, event, session and label. Settings stay.</p>
      </div>

      <ClearDialog open={clearing} snap={snap} onClose={() => setClearing(false)} onNotice={onNotice} />
    </Panel>
  );
}

/** Lists what would be deleted and asks you to type CLEAR, since this can't be undone. */
// Tutorial: a second component in the same file. Fine when it's only used here; move it out if
// another file ever needs it.
// Tutorial: a second component in the same file. Fine when it's only used here; move it out if
// another file ever needs it.
function ClearDialog({ open, snap, onClose, onNotice }: { open: boolean; snap: Snapshot; onClose: () => void; onNotice: Notice }) {
  const dispatch = useDispatch();
  const [typed, setTyped] = useState("");
  const close = () => {
    setTyped("");
    onClose();
  };
  const clear = async () => {
    const r = await dispatch(clearAllData, undefined);
    close();
    onNotice(r.ok ? "All data cleared." : r.error, r.ok ? "info" : "error");
  };
  const counts = [
    ["Tasks", snap.tasks.length],
    ["Events", snap.events.length],
    ["Sessions", snap.sessions.length],
    ["Reminders", snap.reminders.length],
    ["Projects", snap.projects.length],
    ["Labels", snap.categories.length + snap.tags.length + snap.taskTypes.length],
  ] as const;

  return (
    <Dialog open={open} title="Clear all data?" onClose={close}>
      <ul className={s.counts} aria-label="This deletes">
        {counts.map(([name, n]) => <li key={name}><span>{name}</span><b>{n}</b></li>)}
      </ul>
      <p>It can’t be undone. Your settings (theme, day end, week start, sounds) stay.</p>
      <Field label="Type CLEAR to confirm" id="clear-confirm">
        {(p) => <input {...p} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="CLEAR" autoComplete="off" />}
      </Field>
      <div className={formStyles.actions}>
        <Button onClick={close}>Cancel</Button>
        <Button variant="danger" disabled={typed.trim().toUpperCase() !== "CLEAR"} onClick={() => void clear()}>Clear everything</Button>
      </div>
    </Dialog>
  );
}
```

**Things to notice:**
- `Dialog` (from `src/ui/parts.tsx`) is the shared pop-up: it fades out, closes on Esc or a click outside, and keeps
  keyboard focus inside while open. You only decide `open` and what's inside.
- The danger button (`variant="danger"`) is the dark button with the red wipe you asked for on Delete and Remove.
- "Clear everything" stays disabled until you type CLEAR, because this can't be undone.

---

## Step 10: Shared Merge and Delete (a custom hook)

Merge and Delete are on every card **and** in the details panel. Rather than writing them twice, they go in a
**custom hook**: a function starting with `use` that holds state and returns things to use. The Tasks page does the
same with `useTaskToggle`.

Create `src/features/settings/useLabelActions.tsx`:

```tsx
// src/features/settings/useLabelActions.tsx
"use client";
import { useState, type ReactNode } from "react";
import { deleteLabel, labelUses, mergeLabels, restoreLabel, type LabelKind } from "@/core/commands/labels";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { Button, CatMark, Dialog, formStyles } from "@/ui/parts";
import { KIND_WORDS, sortedLabels, usesText, type Label } from "./view";
import s from "./settings.module.css";

export type Notice = (message: string, tone?: "info" | "error", action?: { label: string; onClick: () => void }) => void;

/**
 * Merge and Delete for labels, shared by the list and the details panel (the same idea as useTaskToggle on the
 * Tasks page). It returns two functions to start an action, and `dialogs`, which the caller renders once.
 *  - Delete: an unused label goes at once, with Undo in the notice. One in use asks first.
 *  - Merge: pick the label it becomes; everything using it moves over.
 */
// Tutorial: a custom hook is just a function whose name starts with "use" and that calls other
// hooks. It bundles state + behaviour + dialogs so two components can share them.
// Tutorial: a custom hook is just a function whose name starts with "use" and that calls other
// hooks. It bundles state + behaviour + dialogs so two components can share them.
export function useLabelActions(snap: Snapshot, kind: LabelKind, onNotice: Notice, onGone: (id: ID) => void): {
  askMerge: (label: Label) => void;
  askDelete: (label: Label) => void;
  dialogs: ReactNode;
} {
  const dispatch = useDispatch();
  const [merging, setMerging] = useState<Label | null>(null);
  const [target, setTarget] = useState<ID | null>(null);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const word = KIND_WORDS[kind].one;

  const remove = async (label: Label) => {
    const r = await dispatch(deleteLabel, { kind, id: label.id });
    if (!r.ok) return onNotice(r.error, "error");
    onGone(label.id);
    const used = Object.values(labelUses(snap, kind, label.id)).some((n) => n > 0);
    // Undo only for unused labels: putting a used one back wouldn't put it back on the tasks that had it.
    onNotice(`${label.name} deleted.`, "info", used ? undefined : {
      label: "Undo",
      onClick: () => void dispatch(restoreLabel, { kind, record: label }),
    });
  };

  const askDelete = (label: Label) => {
    const used = Object.values(labelUses(snap, kind, label.id)).some((n) => n > 0);
    if (used) setDeleting(label);
    else void remove(label);
  };

  const merge = async () => {
    if (!merging || !target) return;
    const into = sortedLabels(snap, kind).find((x) => x.id === target);
    const r = await dispatch(mergeLabels, { kind, fromId: merging.id, intoId: target });
    setMerging(null);
    if (!r.ok) return onNotice(r.error, "error");
    onGone(merging.id);
    onNotice(`${merging.name} merged into ${into?.name ?? "it"}.`);
  };

  const others = merging ? sortedLabels(snap, kind).filter((x) => x.id !== merging.id) : [];
  const into = others.find((x) => x.id === target);
  const mergingUses = merging ? usesText(labelUses(snap, kind, merging.id)) : "";
  const mergeHelp = !merging || !into
    ? `Choose the ${word} it becomes.`
    : `${mergingUses === "Not used" ? "Nothing uses it yet" : `${mergingUses} get “${into.name}” instead`}, then “${merging.name}” is deleted. Anything that already has “${into.name}” just loses “${merging.name}”.`;

  // Tutorial: JSX is just a value, so it can be stored in a variable and returned for the caller to render.
  // Tutorial: JSX is just a value, so it can be stored in a variable and returned for the caller to render.
  const dialogs = (
    <>
      <Dialog open={merging !== null} title={`Merge “${merging?.name ?? ""}” into…`} onClose={() => setMerging(null)}>
        {others.length === 0 ? (
          <p>There is no other {word} to merge it into yet.</p>
        ) : (
          <div className={s.targets} role="group" aria-label={`Merge into`}>
            {others.map((x) => (
              <button key={x.id} type="button" className={s.chip} aria-pressed={x.id === target} onClick={() => setTarget(x.id)}>
                {kind === "category" && <CatMark color={categoryColor([x.id], snap.categories)} />}
                {x.name}
              </button>
            ))}
          </div>
        )}
        <p className={s.help} aria-live="polite">{mergeHelp}</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setMerging(null)}>Cancel</Button>
          <Button variant="primary" disabled={!into} onClick={() => void merge()}>Merge</Button>
        </div>
      </Dialog>

      <Dialog open={deleting !== null} title={`Delete “${deleting?.name ?? ""}”?`} onClose={() => setDeleting(null)}>
        <p>
          Used by {deleting ? usesText(labelUses(snap, kind, deleting.id)).replace(/ · /g, " and ") : ""}. They lose this {word}; nothing else about
          them changes.{kind === "type" ? " Its estimate suggestions go too." : ""} To keep them grouped, merge it into another {word} instead.
        </p>
        <div className={formStyles.actions}>
          <Button onClick={() => setDeleting(null)}>Keep it</Button>
          <Button variant="danger" onClick={async () => { const d = deleting; setDeleting(null); if (d) await remove(d); }}>Delete</Button>
        </div>
      </Dialog>
    </>
  );

  return {
    askMerge: (label) => {
      setTarget(null);
      setMerging(label);
    },
    askDelete,
    dialogs,
  };
}
```

**How it connects:** the page calls `useLabelActions(...)` once and gets `askMerge`, `askDelete` and `dialogs`. It
passes `askMerge` and `askDelete` to both the Labels panel and the details panel, and renders `dialogs` once.
Whichever panel you click from, the same dialog opens.

---

## Step 11: The Labels panel

The biggest component: tabs, a card per label, the colour palette, drag-and-drop reordering, and the Add box.

Create `src/features/settings/LabelsPanel.tsx`:

```tsx
// src/features/settings/LabelsPanel.tsx
"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createCategory, createTag, createTaskType, labelUses, recolorCategory, reorderLabels, type LabelKind } from "@/core/commands/labels";
import { CATEGORY_COLORS, type Category, type CategoryColor, type ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { Button, CatMark, Field, Panel, Tabs } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { KIND_WORDS, sortedLabels, usesText, type Label } from "./view";
import s from "./settings.module.css";

const HELP: Record<LabelKind, string> = {
  category: "Up to two per task or event; the first one’s colour marks it everywhere. Drag (or use the arrows) to set the order used in pickers and filters. Click a card for its details and notes, the diamond to recolour it.",
  tag: "Free labels, as many per task or event as you like. Drag (or use the arrows) to set the order used in pickers. Click a card for its details and notes.",
  type: "One per task. Finished tasks of a type suggest estimates for new ones (“Lab report usually takes about 3 h”). Sorted A–Z. Click a card for its details and notes.",
};
// Tutorial: a lookup table instead of if/else: CREATE[kind] picks the right create command.
// Tutorial: a lookup table instead of if/else: CREATE[kind] picks the right create command.
const CREATE = { category: createCategory, tag: createTag, type: createTaskType };

interface Props {
  snap: Snapshot;
  kind: LabelKind;
  onKind: (kind: LabelKind) => void;
  selected: ID | null;
  onOpen: (id: ID) => void;
  askMerge: (label: Label) => void;
  askDelete: (label: Label) => void;
  onNotice: Notice;
}

/** Categories, tags and task types: one tab each, a card per label, and a box to add a new one. */
export default function LabelsPanel({ snap, kind, onKind, selected, onOpen, askMerge, askDelete, onNotice }: Props) {
  const dispatch = useDispatch();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [dragId, setDragId] = useState<ID | null>(null);
  const [overId, setOverId] = useState<ID | null>(null);
  const labels = sortedLabels(snap, kind);
  const sortable = kind !== "type"; // task types have no order of their own
  const words = KIND_WORDS[kind];

  /** Saves a new order: `from` moves to where `to` is. Used by drag and drop and by the arrow buttons. */
  // Tutorial: ids.splice(from, 1) takes the item out; the outer splice puts it back in at `to`'s place.
  // Tutorial: ids.splice(from, 1) takes the item out; the outer splice puts it back in at `to`'s place.
  const move = async (from: ID, to: ID) => {
    if (kind === "type" || from === to) return;
    const ids = labels.map((x) => x.id);
    ids.splice(ids.indexOf(to), 0, ...ids.splice(ids.indexOf(from), 1));
    const r = await dispatch(reorderLabels, { kind, ids });
    if (!r.ok) onNotice(r.error, "error");
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(CREATE[kind], { id: crypto.randomUUID(), name });
    if (!r.ok) return setError(r.error);
    onNotice(`${name.trim()} added.`);
    setName("");
    setError(undefined);
  };

  return (
    <Panel title="Labels" id="settings-labels" code="02 / LBL" style={{ gridArea: "labels" }} guide="settings-labels">
      <div className={s.tabs}>
        <Tabs<LabelKind> idBase="labels" label="Kind of label" value={kind} onChange={onKind}
          tabs={(["category", "tag", "type"] as const).map((k) => ({ id: k, label: KIND_WORDS[k].many, count: sortedLabels(snap, k).length }))} />
      </div>
      <p className={s.help}>{HELP[kind]}</p>

      <div id="labels-panel" role="tabpanel" aria-labelledby={`labels-tab-${kind}`} className={s.list} data-scroll="">
        {labels.length === 0 && <p className={s.empty}>None yet. Add one below, or create them while filling in a task or event.</p>}
        {/* Tutorial: .map turns each label into a card. React needs a unique `key` on each one (the id) */}
        {/* to know which card is which when the list changes. */}
        {/* Tutorial: .map turns each label into a card. React needs a unique `key` on each one (the id) */}
        {/* to know which card is which when the list changes. */}
        {labels.map((x, i) => {
          const uses = usesText(labelUses(snap, kind, x.id));
          const cls = [s.row, kind !== "category" && s.noColor, x.id === selected && s.selected, x.id === dragId && s.dragging, x.id === overId && x.id !== dragId && s.dropTarget].filter(Boolean).join(" ");
          return (
            <div
              key={x.id}
              className={cls}
              // HTML drag and drop: the card is draggable; dropping it on another card moves it there.
              draggable={sortable}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragId(x.id); }}
              onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setOverId(x.id); }}
              onDrop={(e) => { e.preventDefault(); if (dragId) void move(dragId, x.id); }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}
            >
              {/* The whole card opens the details. It's drawn underneath; the controls below sit on top of it. */}
              <button type="button" className={s.open} onClick={() => onOpen(x.id)} aria-label={`${x.name}, ${uses}. Open details.`} />
              {sortable ? <span className={s.grip} aria-hidden="true" title="Drag to reorder" /> : <span aria-hidden="true" />}
              {kind === "category" && <ColorButton category={x as Category} onPick={async (color) => { const r = await dispatch(recolorCategory, { id: x.id, color }); if (!r.ok) onNotice(r.error, "error"); }} />}
              <span className={s.label}>{x.name}</span>
              <span className={`${s.uses} ${uses === "Not used" ? s.unused : ""}`}>{uses}</span>
              <span className={s.rowButtons}>
                {sortable && (
                  <>
                    <Button size="small" icon="up" aria-label={`Move ${x.name} up`} disabled={i === 0} onClick={() => void move(x.id, labels[i - 1].id)} />
                    <Button size="small" icon="down" aria-label={`Move ${x.name} down`} disabled={i === labels.length - 1} onClick={() => void move(x.id, labels[i + 1].id)} />
                  </>
                )}
                <Button size="small" onClick={() => askMerge(x)}>Merge</Button>
                <Button size="small" variant="danger" onClick={() => askDelete(x)}>Delete</Button>
              </span>
            </div>
          );
        })}
      </div>

      <form className={s.add} onSubmit={add} noValidate>
        <Field label={`New ${words.one}`} id="label-new" error={error}>
          {(p) => <input {...p} value={name} onChange={(e) => { setName(e.target.value); setError(undefined); }} placeholder={`New ${words.one}`} maxLength={40} />}
        </Field>
        <Button type="submit" variant="primary" icon="plus" style={{ marginTop: 16 }}>Add</Button>
      </form>
    </Panel>
  );
}

/**
 * The colour diamond and its palette. The palette is a popover (the Popover API): the browser opens it in the
 * top layer and closes it on Esc or a click outside. `popoverTarget` on the button wires the two together.
 */
// Tutorial: useRef gives a box that holds the real HTML element after it is drawn, so we can
// measure it (getBoundingClientRect) and position the palette.
// Tutorial: useRef gives a box that holds the real HTML element after it is drawn, so we can
// measure it (getBoundingClientRect) and position the palette.
function ColorButton({ category, onPick }: { category: Category; onPick: (color: CategoryColor) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = `palette-${category.id}`;
  // Each time it opens, put it just under the diamond.
  // Tutorial: useEffect runs after React has drawn the component. The function it returns runs
  // when the component goes away: that's where listeners are removed.
  // Tutorial: useEffect runs after React has drawn the component. The function it returns runs
  // when the component goes away: that's where listeners are removed.
  useEffect(() => {
    const p = pop.current;
    if (!p) return;
    const place = (e: Event) => {
      if ((e as ToggleEvent).newState !== "open" || !button.current) return;
      const r = button.current.getBoundingClientRect();
      p.style.left = `${Math.min(r.left, window.innerWidth - 230)}px`;
      p.style.top = `${r.bottom + 6}px`;
    };
    p.addEventListener("toggle", place);
    return () => p.removeEventListener("toggle", place);
  }, []);
  return (
    <>
      <button ref={button} type="button" className={s.swatch} popoverTarget={id} aria-label={`Colour of ${category.name}: ${category.color}. Change.`}>
        <CatMark color={colorVar(category.color)} />
      </button>
      <div ref={pop} id={id} popover="auto" className={s.palette} role="dialog" aria-label={`Colour for ${category.name}`}>
        <span className={s.paletteTitle}>Colour · {category.name}</span>
        {CATEGORY_COLORS.map((c) => (
          <button key={c} type="button" className={s.color} aria-pressed={c === category.color} onClick={() => { onPick(c); pop.current?.hidePopover(); }}>
            <span className={s.big} style={{ background: colorVar(c), clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" }} />
            {c}
          </button>
        ))}
      </div>
    </>
  );
}
```

**Things to notice:**
- **Tabs:** the shared `Tabs` component takes `idBase="labels"`, so the list underneath has
  `id="labels-panel"` and `aria-labelledby="labels-tab-..."`. That wiring tells screen readers which tab owns the
  list.
- **Drag and drop:** the browser's built-in drag events (`draggable`, `onDragStart`, `onDragOver`, `onDrop`). The
  arrow buttons do the same `move(...)` for people using a keyboard.
- **Popover API:** the palette is `popover="auto"` and the diamond has `popoverTarget={id}`. The browser opens it on
  click and closes it on Esc or an outside click, so the "popups close when you click outside" rule comes for free.
- **Form:** the Add box is a `<form>`, so pressing Enter submits it. `noValidate` turns off the browser's own
  error bubbles; the command's message shows under the field instead.

---

## Step 12: The details panel

Create `src/features/settings/LabelDetail.tsx`:

```tsx
// src/features/settings/LabelDetail.tsx
"use client";
import { useState, type FormEvent } from "react";
import { renameLabel, setLabelNotes, type LabelKind } from "@/core/commands/labels";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { dayName } from "@/ui/format";
import { Button, CatMark, Divider, Field, SidePanel, Tag } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { KIND_WORDS, labelDetail, type Label } from "./view";
import s from "./settings.module.css";

interface Props {
  snap: Snapshot;
  kind: LabelKind;
  label: Label;
  today: DateKey;
  nowMinute: number;
  onClose: () => void;
  onMerge: () => void;
  onDelete: () => void;
  onNotice: Notice;
}

/**
 * One label in the side panel: four numbers, your notes, what's coming up with it, and Rename / Merge / Delete.
 * Same layout and behaviour as the task and event panels (SidePanel does the fade and the outside-click close).
 */
export default function LabelDetail({ snap, kind, label, today, nowMinute, onClose, onMerge, onDelete, onNotice }: Props) {
  const dispatch = useDispatch();
  const [notes, setNotes] = useState(label.notes ?? "");
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(label.name);
  const [nameError, setNameError] = useState<string>();
  const words = KIND_WORDS[kind];
  // Tutorial: all the numbers come from view.ts. This file only lays them out.
  // Tutorial: all the numbers come from view.ts. This file only lays them out.
  const detail = labelDetail(snap, kind, label.id, today, nowMinute);

  // Notes are kept in the box while you type and saved when you leave it.
  // Tutorial: saving on blur (leaving the box) instead of on every key keeps the database quiet.
  // Tutorial: saving on blur (leaving the box) instead of on every key keeps the database quiet.
  const saveNotes = async () => {
    if (notes.trim() === (label.notes ?? "")) return;
    const r = await dispatch(setLabelNotes, { kind, id: label.id, notes });
    onNotice(r.ok ? "Notes saved." : r.error, r.ok ? "info" : "error");
  };

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(renameLabel, { kind, id: label.id, name });
    if (!r.ok) return setNameError(r.fields?.name ?? r.error);
    setRenaming(false);
    onNotice("Renamed. Everything using it shows the new name.");
  };

  return (
    <SidePanel title={label.name} onClose={onClose}>
      {renaming && (
        <form className={s.rename} onSubmit={rename} noValidate>
          <Field label="New name" id="label-rename" error={nameError}>
            {(p) => <input {...p} value={name} onChange={(e) => { setName(e.target.value); setNameError(undefined); }} autoFocus maxLength={40} />}
          </Field>
          <Button type="submit" variant="primary" icon="check" aria-label="Save name" style={{ marginTop: 16 }} />
        </form>
      )}
      <span className={s.kind}>
        {kind === "category" && <CatMark color={categoryColor([label.id], snap.categories)} />}
        {words.one}
      </span>

      <div className={s.stats}>
        {detail.stats.map((x) => (
          <span key={x.label} className={`${s.stat} ${x.value === null ? s.noValue : ""}`}>
            <b>{x.value ?? "—"}</b>
            <small>{x.label}</small>
          </span>
        ))}
      </div>

      <Field label="Notes" id="label-notes">
        {(p) => <textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => void saveNotes()}
          placeholder={`Anything about this ${words.one}: what goes in it, links, reminders to yourself.`} />}
      </Field>

      <Divider label="Coming up" right={<span className={s.help}>{detail.upcomingTotal > detail.upcoming.length ? `${detail.upcoming.length} of ${detail.upcomingTotal}` : detail.upcomingTotal}</span>} />
      {detail.upcoming.length === 0 ? (
        <p className={s.empty}>No open tasks or upcoming events with this {words.one}.</p>
      ) : (
        <ul className={s.upcoming}>
          {detail.upcoming.map((u) => (
            <li key={u.key}>
              <b className={u.overdue ? s.late : ""}>{u.overdue ? "Overdue" : dayName(u.date, today)}</b>
              <span><Tag soft={u.kind === "Event"}>{u.kind}</Tag></span>
              <span>{u.title}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={s.panelActions}>
        <Button onClick={() => { setName(label.name); setNameError(undefined); setRenaming((v) => !v); }}>{renaming ? "Cancel" : "Rename"}</Button>
        <Button onClick={onMerge}>Merge</Button>
        <Button variant="danger" onClick={onDelete}>Delete</Button>
      </div>
    </SidePanel>
  );
}
```

**How it connects:**
- `SidePanel` (shared) does the slide-in, the fade-out and closing on an outside click, exactly like the task and
  event panels.
- The numbers and Coming up list come from `labelDetail` in `view.ts` (step 4).
- Rename, notes, Merge and Delete all end in a command, so the list behind the panel updates by itself (it reads the
  same live data).

---

## Step 13: The page that ties it together

Now replace your placeholder `src/features/settings/SettingsPage.tsx` completely with:

```tsx
// src/features/settings/SettingsPage.tsx
"use client";
import { useCallback, useState } from "react";
import type { LabelKind } from "@/core/commands/labels";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Toast } from "@/ui/parts";
import DataPanel from "./DataPanel";
import GeneralPanel from "./GeneralPanel";
import LabelDetail from "./LabelDetail";
import LabelsPanel from "./LabelsPanel";
import { useLabelActions, type Notice } from "./useLabelActions";
import { sortedLabels } from "./view";
import s from "./settings.module.css";

/** The ⓘ guide's stops. Each `target` matches a panel's `guide` prop. */
const GUIDE: GuideStep[] = [
  { target: "settings-general", title: "General", body: "Theme, when your day ends, which day starts the week, and sounds. Changes save as you make them." },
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
    <div className={s.page}>
      <div className={s.toolbar}>
        <h1 className={s.pageTitle}>Settings</h1>
        <span className={s.hint}>Changes save as you make them</span>
      </div>

      <div className={`${s.grid} ${label ? s.withPanel : ""}`}>
        {/* key: if the settings are replaced (cleared, another tab), the day-end box starts again from the saved value. */}
        <GeneralPanel key={snap.settings.dayEndMinute} settings={snap.settings} onNotice={say} />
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
        <DataPanel snap={snap} onNotice={say} />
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
```

**Why two components?** `SettingsPage` waits until the data and the clock are ready; `SettingsContent` is the real
page and can assume they are. React's rule is that hooks must run in the same order on every render, so they can't
come after an early `return`. Splitting the page avoids the problem neatly.

**The `key` trick:** `<LabelDetail key={label.id} ... />` tells React "this is a different panel when the id
changes". Opening another label throws away the old panel's state (typed notes, rename box) instead of mixing them up.

Save, open /settings, and the full page should appear.

---

## Step 14: Check everything

Run all three checks. All should pass before you commit:

```powershell
npx tsc --noEmit          # types: no output means no errors
npx vitest run            # tests: about 259 passed
npx next build            # the production build
```

(If the dev server is running, `npx next build` can complain about files in use; stop the dev server with Ctrl+C
first, then start it again afterwards.)

Then click through it in the browser:

- [ ] Theme: System / Light / Dark change the page at once; the moon button agrees.
- [ ] Day end: type `5`, `0130`, `13:00` (error), leave the box; a notice confirms valid ones.
- [ ] Week start: the Home calendar starts on the chosen day.
- [ ] Labels: switch tabs; click a card → the details panel slides in and the list narrows; click outside → it fades out.
- [ ] Recolour a category; the colour changes on the Tasks and Events pages too.
- [ ] Reorder by dragging and with the arrows.
- [ ] Add a label; try a duplicate name (error under the box).
- [ ] Rename in the details panel; type notes, click elsewhere → "Notes saved."
- [ ] Merge one label into another; Delete an unused one and press Undo.
- [ ] Data: Broken links shows if your old events still point at deleted categories; Remove them.
- [ ] The page fits the window with no page scroll; only the label list scrolls.
- [ ] Try it all in dark mode, and with the keyboard only (Tab, Enter, Esc).

**When something goes wrong:**
- *Red squiggle in VS Code:* hover it. "Cannot find name" usually means a missing import; "Property ... does not
  exist" usually means a typo or a missing field in the type.
- *Page shows an error overlay:* read the first line and the file and line number it points at.
- *Nothing happens on click:* open the browser console (F12). A failed command shows its message in the notice at the
  bottom; if nothing shows, check that the button calls `dispatch`.
- *Compare with mine:* a working copy of every file is saved (see the note at the very end).

---

## Step 15: Commit

```powershell
git status                      # see what changed
git add -A                      # stage everything
git commit -m "Add Settings page: general settings, labels manager with details, data tools"
```

---

## Building the next page on your own

Use this recipe for the next page (Calendar, Layouts, or anything else). Copy from the page that's most similar:
**Events** for a list with a details panel, **Timebox** for drag and drop, **Home** for a grid of widgets,
**Settings** for forms and managing records.

1. **Mockup first.** Agree on the design on the canvas.
2. **List what it needs to store** that isn't stored yet → add fields in `core/model.ts` (optional with `?` if old
   records won't have them).
3. **List every action** (each button that changes something) → one command each in `core/commands/`. Check inputs
   with `fail(...)`; return `done(changes)`.
4. **Test the commands** in `tests/core/`. Run `npx vitest run tests/core/yourfile.test.ts`.
5. **List what it shows that's worked out** (counts, groupings, "next date") → functions in
   `features/<page>/view.ts`, tested in `tests/features/`.
6. **Route:** `src/app/(v2)/<name>/page.tsx` (copy any existing one), and set `built: true` in the menu (`ui/Shell.tsx`).
7. **Styles:** `features/<page>/<page>.module.css`. Start with the `.page` height rule from Settings so it fits the
   window.
8. **Components**, smallest first, then the page component that holds the shared state.
9. **ⓘ guide:** a `GUIDE` list and `usePageGuide(GUIDE)`; give each panel a matching `guide="..."`.
10. **Check:** typecheck, tests, build, then the click-through, dark mode and keyboard.

**Rules to keep (from our design decisions):**
- Use `src/ui/parts.tsx` and `src/ui/pickers.tsx` (Button, Panel, Dialog, SidePanel, Tabs, Toast, DateInput,
  TimeInput, Select, MultiSelect) instead of browser-default controls.
- Every popup closes on a click outside and fades out (Dialog and SidePanel do this for you).
- The page fits the window with no page scroll unless it's stacked on a narrow screen.
- In side panels: Edit (plain) on the left, Delete/Remove (`variant="danger"`) on the right.
- Diamonds use `clip-path`, never a rotated square. Use `CatMark` for category diamonds.
- Components never write to the database: always `dispatch(command, args)`.

**When to ask me:** when you're not sure which layer something belongs in, when a command needs to change several
kinds of records at once, or when a test fails and the message doesn't make sense. Send me the error and the file.

---

## Cheat sheet: the TypeScript and React you met

| You saw | It means |
|---|---|
| `interface Category { name: string; notes?: string }` | The shape of an object. `?` = optional. |
| `type LabelKind = "category" \| "tag" \| "type"` | A value that can only be one of these. |
| `Record<LabelKind, string>` | An object with one entry for each possible key. |
| `function f<T>(x: T): T` | A generic: works for many types, keeps track of which one. |
| `as const` | Treat these values as exactly these values. |
| `x ?? y` | `x`, or `y` if `x` is null or undefined. |
| `x?.y` | `x.y`, or undefined if `x` is null/undefined (no crash). |
| `{ ...obj, name: "B" }` | A copy of `obj` with `name` replaced. |
| `[...list]` | A copy of an array. |
| `async` / `await` | Wait for something that finishes later (like saving). |
| `"use client"` | This component runs in the browser (needed for anything interactive). |
| `useState(initial)` | A value that, when changed, redraws the component. |
| `useEffect(() => {...}, [deps])` | Run code after drawing, again when `deps` change; the returned function cleans up. |
| `useRef()` | A box that holds an HTML element (or any value) without causing a redraw. |
| `useCallback(fn, [])` | The same function between redraws (so a timer or effect doesn't restart). |
| Props: `function Panel({ title }: { title: string })` | A component's inputs, passed like HTML attributes: `<Panel title="General" />`. |
| `{cond && <X />}` | Show `X` only when `cond` is true. |
| `{list.map((x) => <Row key={x.id} ... />)}` | One element per item; `key` must be unique. |
| `className={s.row}` | A class from the CSS module imported as `s`. |
| `dispatch(command, args)` | Ask the store to run a command and save its changes. |
| `useSnapshot()` / `useClock()` | All the data (live) / the current time and your "today". |
