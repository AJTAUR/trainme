import { Suspense } from "react";
import { WorkoutScreen } from "@/components/workout/WorkoutScreen";

export default function Page() {
  // useSearchParams (?start=<templateId>) needs a Suspense boundary for prerendering.
  return (
    <Suspense fallback={<p className="text-slate-400">Loading…</p>}>
      <WorkoutScreen />
    </Suspense>
  );
}
