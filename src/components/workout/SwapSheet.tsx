"use client";

import { ExercisePicker } from "@/components/templates/ExercisePicker";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

/** Full-screen exercise search (name, muscle, equipment) for swapping one exercise in this workout only. */
export function SwapSheet({ currentName, onPick, onClose }: {
  currentName: string; onPick: (e: ExerciseSummary) => void; onClose: () => void;
}) {
  return <ExercisePicker title={`Swap ${currentName}`} onPick={onPick} onClose={onClose} />;
}
