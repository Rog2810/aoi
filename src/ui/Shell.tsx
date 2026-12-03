"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { updateSettings } from "@/core/commands/settings";
import { attention, todayStats } from "@/features/home/view";
import SessionBar from "@/features/timer/SessionBar";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import AttentionTag from "./AttentionTag";
import Boot from "./Boot";
import { LEAVING, useExit } from "./useExit";
import { clockParts } from "./format";
import { GuideOverlay, GuideProvider, useGuideSteps } from "./guide";
import { Icon, type IconName } from "./icons";
import { Button } from "./parts";
import { installScrolling } from "./scrolling";
import s from "./shell.module.css";

interface NavItem { label: string; href: string; icon: IconName; built: boolean }
/** The menu. Pages not rebuilt yet still open the prototype's version. */
const NAV: NavItem[] = [
  { label: "Home", href: "/", icon: "home", built: true },
  { label: "Tasks", href: "/tasks", icon: "tasks", built: true },
  { label: "Events", href: "/events", icon: "events", built: true },
  { label: "Calendar", href: "/calendar", icon: "calendar", built: false },
  { label: "Timebox", href: "/timebox", icon: "timebox", built: true },
  { label: "Layouts", href: "/layouts", icon: "layouts", built: false },
  { label: "Settings", href: "/settings", icon: "settings", built: false },
];

const THEME_KEY = "aoi.theme";

/** Applies the theme setting to <html>, and remembers it so the next load starts in the right theme. */
function useTheme(theme: "system" | "light" | "dark" | undefined) {
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // storage unavailable: the theme still applies for this visit
    }
  }, [theme]);
}

/** Frame for every rebuilt page: start animation, top bar, hidden menu, then the page. */
export default function Shell({ children }: { children: ReactNode }) {
  return (
    <GuideProvider>
      <Boot />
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
  const [systemDark, setSystemDark] = useState(false);
  const [guide, setGuide] = useState(false);
  const steps = useGuideSteps();
  const menuShown = useExit(menu);

  useEffect(() => installScrolling(), []);
  useTheme(snap?.settings.theme);
  useEffect(() => {
    const q = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    setMenu(false);
    setGuide(false);
  }, [path]);

  const theme = snap?.settings.theme ?? "system";
  const dark = theme === "dark" || (theme === "system" && systemDark);
  const need = snap && clock ? attention(snap, clock.today) : null;
  const parts = clock ? clockParts(clock.now) : null;
  // Home has its own Session widget, so the strip hides there and today's numbers take its place.
  const home = path === "/";
  const stats = home && snap && clock ? todayStats(snap, clock.today) : null;

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className={s.top}>
        <Button icon={menu ? "close" : "menu"} aria-label="Menu" aria-expanded={menu} aria-controls="main-menu" onClick={() => setMenu((m) => !m)} />
        <Link href="/" className={s.brand} aria-label="Aoi home">
          <span className={s.logo} aria-hidden="true">LOGO</span>
          <span className={s.word} aria-hidden="true">AOI</span>
        </Link>
        {parts && (
          <div className={s.clock} aria-label={`${parts.date}, ${parts.time}`}>
            <span aria-hidden="true">{parts.date}</span>
            <span aria-hidden="true">{parts.time}</span>
            <small aria-hidden="true">{parts.weekday}</small>
          </div>
        )}
        <SessionBar hidden={home} />
        <div className={s.spacer} />
        {stats && (
          <>
            <span className={s.stat}><b>{stats.sessions}</b><small>{stats.sessions === 1 ? "Session" : "Sessions"} today</small></span>
            <span className={s.stat}><b>{stats.minutes}</b><small>Min worked</small></span>
          </>
        )}
        {need && <AttentionTag tone="red" icon="alert" label="OVERDUE" words="overdue" {...need.overdue} />}
        {need && <AttentionTag tone="blue" icon="bell" label="TODAY" words="due today" {...need.today} />}
        <span className={s.sep} aria-hidden="true" />
        <Button
          icon={dark ? "sun" : "moon"}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => void dispatch(updateSettings, { theme: dark ? "light" : "dark" })}
        />
        {steps.length > 0 && <Button icon="info" aria-label="How this page works" onClick={() => { setMenu(false); setGuide(true); }} />}
      </header>

      {menuShown.mounted && (
        <>
          <button className={`${s.scrim} ${menuShown.leaving ? LEAVING : ""}`} aria-label="Close menu" onClick={() => setMenu(false)} />
          <nav className={`${s.menu} ${menuShown.leaving ? LEAVING : ""}`} id="main-menu" aria-label="Main" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
            <span className={s.track} aria-hidden="true" />
            <ul className={s.items}>
              {NAV.map((n, i) => {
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
                    {n.built ? (
                      <Link href={n.href} className={`${s.item} ${current ? s.current : ""}`} style={style} aria-current={current ? "page" : undefined}>{inner}</Link>
                    ) : (
                      <span className={`${s.item} ${s.soon}`} style={style} aria-disabled="true">{inner}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        </>
      )}

      <main id="main" className={s.main}>{children}</main>
      {guide && steps.length > 0 && <GuideOverlay steps={steps} onClose={() => setGuide(false)} />}
    </>
  );
}
