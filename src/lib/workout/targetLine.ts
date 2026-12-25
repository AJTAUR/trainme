import type { Phase } from "./player";
import type { PlayStep } from "./sections";

export type Piece = { text: string; strong: boolean };

/** Splits a target line into text and the numbers to show in the accent color ("10 reps with 30 lbs"). */
export function emphasize(line: string): Piece[] {
  if (!line) return [];
  const out: Piece[] = [];
  for (const part of line.split(/(\d+(?::\d\d)?(?:\.\d+)?)/)) {
    if (part === "") continue;
    out.push({ text: part, strong: /^\d/.test(part) });
  }
  return out;
}

export function stateLabel(phase: Phase, paused: boolean): string {
  if (paused && phase !== "idle" && phase !== "done") return "Paused";
  return { idle: "Press start", getReady: "Get ready", work: "Work", rest: "Rest", done: "Done" }[phase];
}

/** Right side of the header: "Set 2/3", plus the round ("2/3") when the section repeats. */
export function headerPosition(step: PlayStep): { round: string | null; set: string } {
  const set = step.rounds > 1
    ? `Set ${step.roundSetIndex + 1}/${step.setsPerRound}`
    : `Set ${step.setIndex + 1}/${step.setCount}`;
  return { round: step.rounds > 1 ? `${step.round}/${step.rounds}` : null, set };
}
