import { Suspense } from "react";
import ClassesPage from "@/features/classes/ClassesPage";

export const metadata = { title: "Classes · Aoi" };

/** The Suspense is for reading "?class=<id>" from the address, which is only known in the browser. */
export default function Page() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <ClassesPage />
    </Suspense>
  );
}
