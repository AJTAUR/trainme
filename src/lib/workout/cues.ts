import { beep } from "./beep";
import type { CueKind } from "./player";

const CUES: Record<CueKind, { ms: number; hz: number; buzz: number | number[] }> = {
  warn: { ms: 140, hz: 1040, buzz: 40 },
  go: { ms: 200, hz: 660, buzz: 30 },
  "rest-end": { ms: 300, hz: 740, buzz: 60 },
  end: { ms: 450, hz: 880, buzz: [150, 80, 150] },
};

/** Light haptic where the device has one (not iPhone Safari). Never throws. */
export function buzz(pattern: number | number[], enabled: boolean): void {
  if (!enabled) return;
  try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern); } catch { /* a nicety */ }
}

export function playCue(kind: CueKind, haptics: boolean): void {
  const c = CUES[kind];
  beep(c.ms, c.hz);
  buzz(c.buzz, haptics);
}
