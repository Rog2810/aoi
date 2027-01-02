import type { Look } from "./view";
import s from "./report.module.css";

/** A category's or tag's colour with its two letters, as they appear on the chart. Decorative: its name is written beside it. */
export default function GroupCode({ look }: { look: Look | undefined }) {
  return <span className={s.code} style={{ background: look?.color }} aria-hidden="true">{look?.code}</span>;
}
