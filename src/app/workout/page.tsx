import { Suspense } from "react";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { WorkoutScreen } from "@/components/workout/WorkoutScreen";

export default function Page() {
  // useSearchParams (?start=<templateId>) needs a Suspense boundary for prerendering.
  return (
    <Suspense fallback={<ScreenFrame title="Workout" closeHref="/workouts" closeIcon="back"><p className="px-4 py-6 text-muted">Loading…</p></ScreenFrame>}>
      <WorkoutScreen />
    </Suspense>
  );
}
