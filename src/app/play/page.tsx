import { Suspense } from "react";
import { PlayerScreen } from "@/components/player/PlayerScreen";
import ScreenFrame from "@/components/shell/ScreenFrame";

export default function Page() {
  // useSearchParams (?start=<templateId>) needs a Suspense boundary for prerendering.
  return (
    <Suspense fallback={<ScreenFrame title="Workout" closeHref="/workouts" closeIcon="back"><p className="px-4 py-6 text-muted">Loading…</p></ScreenFrame>}>
      <PlayerScreen />
    </Suspense>
  );
}
