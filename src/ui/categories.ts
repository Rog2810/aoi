import type { Category, CategoryColor, ID } from "@/core/model";

/** The CSS colour for a palette key (design.css has a light and a dark shade for each). */
export const colorVar = (key: CategoryColor | "none"): string => `var(--cat-${key})`;

/** The colour of a record's first category that still exists, or the neutral colour. */
export function categoryColor(ids: ID[], categories: Category[]): string {
  const first = ids.map((id) => categories.find((c) => c.id === id)).find(Boolean);
  return colorVar(first?.color ?? "none");
}

/** "School, Work" from ids, skipping any that were deleted. */
export const namesOf = (ids: ID[], list: { id: ID; name: string }[]): string =>
  ids.map((id) => list.find((x) => x.id === id)?.name).filter(Boolean).join(", ");
