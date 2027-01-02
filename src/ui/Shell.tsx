"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { updateSettings } from "@/core/commands/settings";
import { activeLayout, homeLayout } from "@/core/layout";
import { attention, todayStats } from "@/features/home/view";
import SessionBar from "@/features/timer/SessionBar";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { useSync } from "@/store/syncReact";
import AttentionTag from "./AttentionTag";
import { LEAVING, useExit } from "./useExit";
import { clockParts } from "./format";
import { GuideOverlay, GuideProvider, useGuideSteps, type GuideStep } from "./guide";
import { Icon, type IconName } from "./icons";
import { Button } from "./parts";
import { installScrolling } from "./scrolling";
import { useLook } from "./themes/useLook";
import s from "./shell.module.css";

interface NavItem { label: string; href: string; icon: IconName }
/** The menu. */
const NAV: NavItem[] = [
  { label: "Home", href: "/", icon: "home" },
  { label: "Tasks", href: "/tasks", icon: "tasks" },
  { label: "Events", href: "/events", icon: "events" },
  { label: "Calendar", href: "/calendar", icon: "calendar" },
  { label: "Timebox", href: "/timebox", icon: "timebox" },
  { label: "Classes", href: "/classes", icon: "classes" },
  { label: "Report", href: "/report", icon: "report" },
  { label: "Layouts", href: "/layouts", icon: "layouts" },
  { label: "Settings", href: "/settings", icon: "settings" },
];

/** Shown by the guide button on a page that has no guide of its own yet, so every page has the same button. */
const PLACEHOLDER_GUIDE: GuideStep[] = [
  { target: "page", title: "Tips for this page", body: "A guide for this page is on its way. Until then: the menu at the top left opens every page, and the moon button switches light and dark." },
];

/** Frame for every page: top bar, hidden menu, then the page. It opens straight onto the page. */
export default function Shell({ children }: { children: ReactNode }) {
  return (
    <GuideProvider>
      <Frame>{children}</Frame>
    </GuideProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [guide, setGuide] = useState(false);
  const steps = useGuideSteps();
  const sync = useSync();
  const menuShown = useExit(menu);

  useEffect(() => installScrolling(), []);
  const { theme, mode } = useLook(snap?.settings);
  useEffect(() => {
    setMenu(false);
    setGuide(false);
  }, [path]);

  const nav = snap?.settings.showClasses === false ? NAV.filter((n) => n.href !== "/classes") : NAV;
  const dark = mode === "dark";
  const Backdrop = theme.Backdrop;
  const need = snap && clock ? attention(snap, clock.today) : null;
  const parts = clock ? clockParts(clock.now, theme.clock) : null;
  // Home has its own Session widget, and so may a layout. The strip hides there and today's numbers take its place.
  const layout = snap && (path === "/" ? homeLayout(snap) : path === "/layouts" ? activeLayout(snap) : undefined);
  const ownSession = layout ? layout.widgets.some((w) => w.widget === "session") : path === "/";
  const stats = ownSession && snap && clock ? todayStats(snap, clock.today) : null;

  return (
    <>
      {Backdrop && <Backdrop mode={mode} />}
      <a className="skip" href="#main">Skip to content</a>
      <header className={s.top}>
        <Button icon={menu ? "close" : "menu"} aria-label="Menu" aria-expanded={menu} aria-controls="main-menu" onClick={() => setMenu((m) => !m)} />
        <Link href="/" className={s.brand} aria-label="Aoi home">
          <span className={s.logo} aria-hidden="true">LOGO</span>
          <span className={s.word} aria-hidden="true">Aoi</span>
        </Link>
        {parts && (
          <div className={s.clock} aria-label={`${parts.date}, ${parts.time}`}>
            <span className={s.date} aria-hidden="true">{parts.date}</span>
            <span className={s.time} aria-hidden="true">{parts.time}</span>
            {parts.weekday && <small aria-hidden="true">{parts.weekday}</small>}
          </div>
        )}
        <SessionBar hidden={ownSession} />
        <div className={s.spacer} />
        {stats && (
          <>
            <span className={s.stat}><b>{stats.sessions}</b><small>{stats.sessions === 1 ? "Session" : "Sessions"} today</small></span>
            <span className={s.stat}><b>{stats.minutes}</b><small>Min worked</small></span>
          </>
        )}
        {sync.problem && (
          <Link href="/settings" className={`${s.tag} ${s.stopped}`} aria-label={`Syncing has stopped. ${sync.problem} Open Settings.`}>
            <Icon name="alert" size={16} />
            <small>Sync</small>
          </Link>
        )}
        {need && <AttentionTag tone="late" icon="alert" label="overdue" words="overdue" {...need.overdue} />}
        {need && <AttentionTag tone="today" icon="bell" label="today" words="due today" {...need.today} />}
        <span className={s.sep} aria-hidden="true" />
        <Button
          icon={dark ? "sun" : "moon"}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => void dispatch(updateSettings, { mode: dark ? "light" : "dark" })}
        />
        <Button icon="info" aria-label="How this page works" onClick={() => { setMenu(false); setGuide(true); }} />
      </header>

      {menuShown.mounted && (
        <>
          <button className={`${s.scrim} ${menuShown.leaving ? LEAVING : ""}`} aria-label="Close menu" onClick={() => setMenu(false)} />
          <nav className={`${s.menu} ${menuShown.leaving ? LEAVING : ""}`} id="main-menu" aria-label="Main" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
            <span className={s.track} aria-hidden="true" />
            <ul className={s.items}>
              {nav.map((n, i) => {
                const current = path === n.href;
                const style = { "--d": `${40 + i * 35}ms` } as CSSProperties;
                const inner = (
                  <>
                    <Icon name={n.icon} size={26} />
                    <span className={s.node} aria-hidden="true" />
                    <span className={s.itemLabel}>{n.label}</span>
                  </>
                );
                return (
                  <li key={n.href} style={{ display: "flex" }}>
                    <Link href={n.href} className={`${s.item} ${current ? s.current : ""}`} style={style} aria-current={current ? "page" : undefined}>{inner}</Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </>
      )}

      <main id="main" className={s.main}>{children}</main>
      {guide && <GuideOverlay steps={steps.length > 0 ? steps : PLACEHOLDER_GUIDE} onClose={() => setGuide(false)} />}
    </>
  );
}
