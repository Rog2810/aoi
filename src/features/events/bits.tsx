import type { ShownEvent } from "@/core/classTimes";
import type { Snapshot } from "@/core/snapshot";
import { ClassMark } from "@/features/classes/bits";
import { categoryColor } from "@/ui/categories";
import { CatMark } from "@/ui/parts";

/** The mark in front of an event: its category's, or its class's when it is a lecture, lab or tutorial. */
export const EventMark = ({ event, snap }: { event: ShownEvent; snap: Snapshot }) =>
  event.fromClass ? <ClassMark color={event.fromClass.color} /> : <CatMark color={categoryColor(event.categoryIds, snap.categories)} />;
