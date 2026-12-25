# Aoi

Aoi is a planner for people with more to do than they can keep in their head. It takes your tasks, splits them into work sessions, and helps you fit those sessions around the classes, meetings and other fixed plans in your day.

It runs in your web browser. There's no account to create, and your data stays on your own computer.

![Aoi's Home page: the month, the agenda, today's timebox, the current session and reminders](docs/images/home.jpg)

## How it works

1. **Add a task** with a due date and a guess at how long it will take. Aoi splits that time into sessions.
2. **Add your events**, such as lectures, shifts and appointments, so Aoi knows when you're busy.
3. **Plan your day** by dragging sessions into the free time between events.
4. **Start the timer** when you sit down to work. When you finish, confirm how long you really worked.

If plans change, a session you never got to goes back to your list once the day is over, ready to be planned again.

## What you can do

### Home
See everything at once: the month, your upcoming tasks and events, today's plan, the session you're on, and your reminders.

Reminders are for things without a deadline that come round again, like watering the plants. Each one shows how many days it has been since you last did it.

### Tasks
- See what's not started, in progress and closed today.
- Give a task a start date if it can wait, such as something for reading week. Its line on the calendar begins that day instead of the day you added it, and you can still work on it sooner.
- Change anything about a task later. If you change its estimate, Aoi adjusts the sessions you haven't scheduled yet.
- Add several sessions at once, and delete the ones you don't need.
- Cancel a task you no longer plan to do and keep the time you worked on it, or delete it completely.
- Break a big task into subtasks.
- Organise tasks with categories and tags.
- Create projects for ongoing work with no due date, like a portfolio. Set a weekly target if you like, and link tasks to them.
- Choose the class a task is for, and the assignment it counts for.
- Give tasks a type, such as "Lab report". Once you've completed one, Aoi suggests an estimate for the next based on how long it really took.
- Completed something by mistake? Undo brings the task and its sessions back.

### Events
- Add one-off events, or ones that repeat daily, weekly or monthly, with an end date if you need one.
- Choose whether an event blocks your time or lets you work alongside it.
- Filter the list by category.

### Calendar
- See a whole month. Darker days have more open work, lines show the tasks you have on the go, and diamonds mark due dates.
- Click a day to see its events, what's due and what's in progress, then open that day in the Timebox to plan it.

### Timebox
- Drag sessions onto the day, move them, or drag the bottom edge to change their length.
- If a gap is too short for a whole session, Aoi can place part of it and keep the rest for later.
- Plan sessions for your projects, and see how much time you've put into each one this week.
- Start a draft to rework several days without touching your real plan, then keep the whole draft or discard it. It's saved as you go, so closing Aoi doesn't lose it.
- Your day can run past midnight. It ends at 4:00 AM unless you change that in Settings.

### Classes
- Add a class with how it's graded: each part, its weight, and how many of the lowest grades are dropped. Drag the parts into the order you like. One grade can replace another when it’s higher, like a final replacing the midterm. Aoi works out your average from the work graded so far.
- Set a goal and see what you need on the final to reach it. Move the sliders to try grades out without changing your real ones.
- Make a task count for an assignment, then compare your grades with the time you put in.
- When finished work is past its due date, Aoi lists it so you can add the grade.
- Not a student? Hide Classes in Settings. Nothing is deleted.

### Report
- See the time you worked each day of a week as a bar chart, with one coloured block for each session. Point at a block or tap it to see what it was.
- Compare the week with all time: total, daily and session averages, sessions finished and missed, and your best day.
- Go back through past weeks, look at one category on its own, or read the week as a list.

### Layouts
- Put together your own pages from the widgets on Home, plus one that charts your week: add the ones you want, drag them where you like and pull their edges to resize them.
- Keep as many as you need, such as a Focus page with only the timer and an End of day page with everything on it, and switch between them with the tabs.
- Start from a ready-made page, a copy of one of yours, or a blank one.

### Session timer
- The timer stays in the bar at the top as you move between pages, and keeps counting if you close the tab.
- Pause, skip or finish at any time. When time is up, add 15 more minutes or finish.
- A session left paused for an hour ends by itself. The time you worked is kept.

### Settings
- Choose from eight themes, each in light and dark.
- Set when your day ends and which day your week starts on.
- Show or hide Classes.
- Rename, recolour, reorder, merge or delete your categories, tags and task types.
- Back up everything to a file, and restore it on any computer.

![Aoi's Calendar page: a month with the chosen day's events and tasks beside it](docs/images/calendar.jpg)

## Getting started

Aoi isn't hosted online yet, so for now you run it on your own computer. You need [Node.js](https://nodejs.org) version 20 or newer.

1. Download this project and open a terminal in its folder.
2. Install what it needs (only the first time):

   ```
   npm install
   ```

3. Build it (the first time, and after each update):

   ```
   npm run build
   ```

4. Start it:

   ```
   npm start
   ```

5. Open <http://localhost:3000> in your browser.

**Want to look around first?** Choose **Load demo data** on the Home page. When you're done, clear it in **Settings › Data**.

**Not sure what something does?** Press the **ⓘ** button at the top right for a short tour of the page.

## Your data

- **It's private.** Your tasks and events are saved in your browser and aren't sent anywhere.
- **It stays in one browser.** Aoi doesn't sync, so another browser or device starts empty. To move your data, back it up in one and restore it in the other.
- **Back it up now and then.** Clearing your browser's site data for Aoi deletes everything in it. In **Settings › Data**, **Back up now** saves it all to a file, and **Restore** brings it back. The file isn't locked, so anyone who has it can read it.

## Not available yet

- Syncing between devices
- Sounds
