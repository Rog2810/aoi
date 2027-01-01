# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Aoi is a planner that runs entirely in the browser: Next.js 15 (App Router), React 19 and TypeScript, with all data in IndexedDB through Dexie. It works without a server or account; syncing between devices is optional and goes through the user's own Supabase project. README.md describes every feature and is written for people who use Aoi, not for developers.

## Working agreement

- **Deliver changes as pull requests.** Once a change is built and tested, commit it to a new branch from the latest `main`, push the branch and open a pull request into `main`. No need to ask first.
- **Never push to `main` and never merge a pull request.** The user reviews and merges on GitHub, and the merge is their approval.
- **Say how to get the update.** When a pull request is ready, give its link and the commands to run in the Aoi folder after merging: `git pull`, `npm install` (only if packages changed), `npm run build`, `npm start`.
- Build complete, tested pages. Keep explanations short and in plain words.
- For a new page or a big visual change, show a mockup before building it. Suggestions and second opinions on design are welcome.

## Commands

```
npm run dev                          # http://localhost:3000
npm run build && npm start           # production build; the service worker only registers here
npm run typecheck
npx vitest run --dir tests           # all tests
npx vitest run --dir tests tests/core/tasks.test.ts                    # one file
npx vitest run --dir tests tests/core/tasks.test.ts -t "splitEstimate" # one test or describe block
```

- `npm test` also runs the tests of any old checkouts in `.claude/worktrees/`. `--dir tests` keeps to this one.
- There is no linter. The type check and the tests are the checks.
- Fonts come from Google Fonts at build time (`next/font`), so a build needs internet access.

## Architecture

Data flows one way:

```
IndexedDB → useSnapshot() → view.ts helpers → components
components → dispatch(command, args) → command returns a changeset → saved in one transaction → useSnapshot() updates
```

- **`src/core/`** holds the rules as pure TypeScript: no React, no database, no reading the clock. It may import only from itself and `src/lib/`.
  - `model.ts` defines every stored record, and `changeset.ts` lists the tables.
  - `commands/*.ts` are the only way data changes. A `Command` takes `{ snap, now, newId }` and its arguments, and returns `fail(message, fields?)` or `done(changeBuilder)`. Use `stamp()` for new records and `touch()` for edited ones.
  - `derive.ts` works out everything that isn't a stored fact. For lists, use `lookups(snap)` and `sessionsFor(snap, id)`, which are cached per snapshot.
- **`src/store/`** is the only code that touches Dexie. `run()` reads the snapshot, runs the command and writes the changes in one transaction, so all of it is saved or none of it is.
- **`src/features/<page>/`** has a page's components, its CSS module and `view.ts`: pure functions that work out what to show. Routes in `src/app/(v2)/` only render the page component.
- **`src/ui/`** has the shared pieces: `Shell` (top bar and menu), `parts.tsx` (Button, Panel, Dialog, SidePanel, Tabs, Toast), `pickers.tsx`, the page guide and the themes.

- **Syncing:** `core/sync.ts` has the merge rules, `store/sync.ts` runs one sync, `store/supabase.ts` is the only file that knows Supabase, and `store/syncReact.tsx` decides when to sync. `supabase/sync.sql` is the online side.

### Rules that keep it correct

- **Store facts, derive the rest.** A task's status, estimate and totals, a session's state and number, and class averages are never saved. Only completing or cancelling a task is stored.
- **Class times aren't stored events.** A class stores its `meetings`, and `allEvents(snap)` in `core/classTimes.ts` adds the events they stand for. Use it instead of `snap.events` for anything about when the user is busy. The ids of those events must stay the same, because Google Calendar knows them by id.
- **A cancelled day stays on the event** (`cancelled` on an event or a class). `occursOn` and `nextOccurrences` leave cancelled days out; `fallsOn` includes them, for places that show them crossed out. How the user made it to a day (`attendance`) is stored the same way; `attendanceShares` in `features/events/view.ts` counts it and ignores cancelled days.
- **One command per user action.** Never chain several dispatches to make one change; put it all in one command.
- **Never change a snapshot in place.** Every component shares it, and `lookups` caches by it.
- **"Today" is the user's day, not the calendar date.** It ends at 4:00 AM by default (a setting). Use `dayOf` or `todayOf` in core and `useClock().today` in components.
- **Slot minutes can go past 1440.** They count from midnight at the start of `date`, so 1500 is 1:00 AM the next morning and still part of that day.
- **The timer is stored**, so it survives reloads and is shared between tabs. `SessionBar` sends `tidyUp` every 30 seconds: it ends sessions paused for an hour and releases missed ones. It must stay safe to run repeatedly.
- **A draft plan** (`commands/draft.ts`) stores only the sessions it changes, and only the Timebox shows it.

- **Commands don't know about syncing.** Each device compares its data with a copy of what it last synced (the `synced` table), so any change is picked up by itself. A job that two devices can both run by themselves must make fixed ids (see `splitWorked`), or it makes duplicates.
- **One device never mixes two accounts' data.** The `owner` table says whose data is here, also after signing out. `syncOnce` throws `OtherOwner` when someone else signs in, and nothing syncs until they replace the data or sign out.
- **Signing in with Google** uses Google's own button (`features/settings/GoogleButton.tsx`), so that Google's window should name Aoi's address instead of Supabase's. It appears only when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set.
- **The calendar link** (`core/calendarFile.ts`, `store/calendarLink.ts`) is a file of the events in Supabase Storage, sent after a sync when it changed. Whether the file exists is what says the link is on, so nothing about it is stored in Aoi. A device must never make a missing file again by itself: its link was turned off.
- **Google Calendar** (`core/googleEvents.ts`, `store/google.ts`, `store/useGoogle.ts`): after a sync, all events go to the Edge Function in `supabase/functions/google-calendar`, which sends Google only what changed. The key to Google stays in the `google_links` table and must never reach the browser. The function is one file without imports, because people paste it into Supabase's editor; a change to it only works once they paste it again, so keep it able to work with older copies of Aoi.
- **`tidy` in `core/sync.ts` puts right what merging can break,** such as two slots for one session. A new link between records may need a rule there.
- **Old records stay in people's databases.** A default added to `fromRecords` also goes in `filledIn` in `core/sync.ts`, and a `meta` record that is no longer used goes in `RETIRED` there. Otherwise other devices refuse it.

### Adding things

- **A stored field or table:**
  1. Update `model.ts`. A new table also goes in `changeset.ts` and `snapshot.ts`, and in a new `this.version(n)` in `store/db.ts`. Never edit a published version.
  2. Give old records a default in `fromRecords`, or make the field optional.
  3. Add its check to `commands/backup.ts`. The type check fails until you do. Backups made before the change must still restore, so a new field needs `maybe(...)`.
- **A theme:** a token file in `ui/themes/`, its import in `app/(v2)/layout.tsx`, and an entry in `ui/themes/registry.ts`. No component changes.
- **A widget:** a component that draws a `<Panel>`, plus an entry in `features/home/widgets.tsx`. Saved layouts use the widget's id, so never change one that has shipped.
- **A page or large feature** also needs its menu item in `Shell.tsx`, a guide (`usePageGuide` with a module-level array), demo data in `commands/data.ts`, and the README.

Tests use the helpers in `tests/core/helpers.ts`: `ok` and `err` run a command against an in-memory snapshot, with fixed ids and a fixed date (Tuesday 2026-12-01). `tests/store.test.ts` covers the database using `fake-indexeddb`.

## Design rules

The look is a calm, minimal technical display, inspired by the Arknights interface but never copying it: no game logos, icons, fonts or audio.

- **Use tokens, not raw values.** Colours, fonts, corners and motion come from the variables in `ui/design.css`.
- **Colours have fixed meanings:** `--blue` is current or in progress, `--orange` needs you now, `--red` is overdue or missed, `--sage` is done.
- **Themes change only the look.** Widgets, layout, page margins, gaps, panel padding, the meaning of colours and accessibility stay the same in all eight. Check visual changes in several themes, in light and dark.
- **No browser-default controls.** Use `DateInput`, `TimeInput` (typed, not a picker), `Select` and `MultiSelect` from `ui/pickers.tsx`.
- **Every pop-up closes on a click outside it and on Esc,** and fades out (`useExit`). Forms start on their first field.
- **Pages fit the window** instead of scrolling, except when stacked in a narrow one. Widgets shrink, and long lists scroll inside them (`data-scroll="drag"`).
- **Panel buttons:** Edit on the left in the plain style, Delete or Remove on the right in the `danger` style. Away from its own page, a panel shows "Open in Tasks" or "Open in Events" instead of Edit.
- **Help goes in the page guide** (the ⓘ button), not in text on the page.
- **Keep it quiet:** subtle motion that respects reduced-motion settings, few decorations, and no game-like rewards, missions or start-up animation. Those were built and then removed on purpose.

## Product decisions to keep

- Completing a task drops its unworked sessions and frees their slots. Undo restores them.
- A task has at most two categories and one type, and any number of tags. All three can be created from the form's search box.
- A type's usual time is offered as an estimate, never filled in automatically.
- Sessions are at least 15 minutes everywhere (`MIN_SESSION_MINUTES`).
- If only part of a task's session fits a gap, that part is placed and the rest stays waiting. Unscheduling it restores its original length.
- A project's sessions exist only while scheduled, so unscheduling one that was never worked on deletes it.
- Projects are created on the Tasks page, and edited, archived and restored in the Timebox.
- Calendar and Events are separate pages.
- Hiding Classes never deletes anything.
- An assignment is completed only when the user marks it so, never because its due date passed or its tasks are done. Its grade box appears then.

## Not built yet

- **Sounds.** The `sound` setting exists but nothing uses it, and its switch is hidden. The plan is off by default, one audio file per sound chosen by the user, and silence if a file is missing. Don't synthesize sounds.
- **A real logo.** The top bar shows a placeholder.

`docs/tutorials/settings-page.md` is a walkthrough of how one page was built. Its overview of the layers still holds, but the code may have moved on since.
