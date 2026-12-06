/**
 * The theme presets. A theme changes only how Aoi looks: every preset shows the same widgets, data, layout and
 * interactions. Each one is
 *   - a token file (ui/themes/<id>.css): colours, fonts, corners, hover style, spacing, for light and dark;
 *   - an entry here: its name for Settings, how the top bar writes the date, how session marks are drawn, and
 *     an optional decorative layer drawn behind the page.
 * Adding a preset means adding both, with no component changes. Fonts are declared in app/(v2)/layout.tsx.
 */
import type { ComponentType } from "react";
import type { MarkStyle } from "../marks";
import ConstellationBackdrop from "./ConstellationBackdrop";

export type Mode = "light" | "dark";

export interface ThemeDef {
  id: string;
  name: string;
  /** One line for its card in Settings › Appearance. */
  blurb: string;
  /** How the top bar writes the date: "2026/12/01 TUE" or "Tuesday, 1 December". */
  clock: "numeric" | "words";
  /** How session marks are drawn in each mode: the mark's shape, the line joining them, and their route. */
  marks: Record<Mode, MarkStyle>;
  /** Whether the task panel's session list uses the marks too (otherwise small bars). */
  listMarks: boolean;
  /** How the Session widget draws progress: a ring, or an orbit (a star circling at night, a sun rising over a horizon by day). */
  timer: "ring" | "orbit";
  /** Drawn behind every page (stars, the sun, a paper grain...). Decorative only: hidden from screen readers. */
  Backdrop?: ComponentType<{ mode: Mode }>;
}

export const DEFAULT_THEME = "original";

export const THEMES: ThemeDef[] = [
  { id: "original", name: "Original", blurb: "Cut corners, warm greys and dark plates.", clock: "numeric",
    marks: { light: { shape: "diamond", line: "straight", route: "zigzag" }, dark: { shape: "diamond", line: "straight", route: "zigzag" } },
    listMarks: false, timer: "ring" },
  { id: "quiet", name: "Quiet", blurb: "Neutral greys, one indigo accent, rounded and roomy.", clock: "words",
    marks: { light: { shape: "circle", line: "straight", route: "zigzag" }, dark: { shape: "circle", line: "straight", route: "zigzag" } },
    listMarks: true, timer: "ring" },
  { id: "constellation", name: "Constellation", blurb: "Stars at night, the sun by day, with a serif for titles.", clock: "words",
    marks: { light: { shape: "circle", line: "curved", route: "arc" }, dark: { shape: "circle", line: "straight", route: "zigzag" } },
    listMarks: true, timer: "orbit", Backdrop: ConstellationBackdrop },
  { id: "glass", name: "Glass", blurb: "Frosted panels over a soft wallpaper of colour.", clock: "words",
    marks: { light: { shape: "circle", line: "curved", route: "zigzag" }, dark: { shape: "circle", line: "curved", route: "zigzag" } },
    listMarks: true, timer: "ring" },
  { id: "tonal", name: "Tonal", blurb: "Calm tones of one teal, very round and flat.", clock: "words",
    marks: { light: { shape: "square", line: "straight", route: "zigzag" }, dark: { shape: "square", line: "straight", route: "zigzag" } },
    listMarks: true, timer: "ring" },
  { id: "blueprint", name: "Blueprint", blurb: "Graph paper, one ink, hairline frames and hatching.", clock: "numeric",
    marks: { light: { shape: "square", line: "right-angle", route: "zigzag" }, dark: { shape: "square", line: "right-angle", route: "zigzag" } },
    listMarks: false, timer: "ring" },
  { id: "cuttingmat", name: "Cutting Mat", blurb: "Paper sheets on a green cutting mat.", clock: "numeric",
    marks: { light: { shape: "circle", line: "dashed", route: "zigzag" }, dark: { shape: "circle", line: "dashed", route: "zigzag" } },
    listMarks: false, timer: "ring" },
  { id: "pastel", name: "Pastel", blurb: "Watercolour washes on warm paper, with a soft serif.", clock: "words",
    marks: { light: { shape: "circle", line: "curved", route: "zigzag" }, dark: { shape: "circle", line: "curved", route: "zigzag" } },
    listMarks: false, timer: "ring" },
];

/** The theme with this id, or the default one for an id that no longer exists. */
export const themeOf = (id: string | undefined): ThemeDef => THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;

/** Where the theme and mode are mirrored, so the next load can set them before first paint. */
export const LOOK_KEY = "aoi.look";

/**
 * Runs in <head> before the page paints: sets data-theme and data-mode on <html> from the saved look, so the
 * wrong theme never flashes. "system" (or nothing saved) follows the device. Older versions saved only the mode,
 * under "aoi.theme". Shell keeps these attributes in step afterwards.
 */
export const lookScript = `try{var d=document.documentElement,v={};try{v=JSON.parse(localStorage.getItem(${JSON.stringify(LOOK_KEY)})||"{}")||{}}catch(e){}
var m=v.mode||localStorage.getItem("aoi.theme");if(m!=="light"&&m!=="dark")m=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
var t=v.theme;if(${JSON.stringify(THEMES.map((t) => t.id))}.indexOf(t)<0)t=${JSON.stringify(DEFAULT_THEME)};
d.dataset.theme=t;d.dataset.mode=m}catch(e){}`;
