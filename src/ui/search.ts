/** `color` draws a category's mark in front, or a class's with `mark: "class"`. */
export interface Option { value: string; label: string; hint?: string; color?: string; mark?: "class" }

/** The option whose label is exactly the text (ignoring case and outer spaces), if any. */
export const exactOption = (options: Option[], text: string): Option | undefined =>
  options.find((o) => o.label.toLowerCase() === text.trim().toLowerCase());

/** Options whose label contains the text (ignoring case), the ones that start with it first. Empty text keeps all. */
export function searchOptions(options: Option[], query: string): Option[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const hits = options.filter((o) => o.label.toLowerCase().includes(q));
  return [...hits.filter((o) => o.label.toLowerCase().startsWith(q)), ...hits.filter((o) => !o.label.toLowerCase().startsWith(q))];
}
