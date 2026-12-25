export type Unit = "lb" | "kg";

const LB_PER_KG = 2.2046;

function stepForKg(kg: number): number {
  if (kg < 5) return 1;
  if (kg < 20) return 2;
  return 5;
}

function stepForLb(lb: number): number {
  return lb < 20 ? 1 : 5;
}

export function convertWeight(value: number, from: Unit, to: Unit): number {
  if (from === to) return value;
  if (from === "lb") {
    const kg = value / LB_PER_KG;
    const step = stepForKg(kg);
    return Math.max(0, Math.round(kg / step) * step) || 0;
  }
  const lb = value * LB_PER_KG;
  const step = stepForLb(lb);
  return Math.max(0, Math.round(lb / step) * step) || 0;
}

export function parseWeightInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** The step of a +/- weight button at `value`: small loads move by 1 or 2, heavier ones by 5. */
export function weightStep(value: number, unit: Unit): number {
  return unit === "kg" ? stepForKg(value) : stepForLb(value);
}

/** Exact conversion for totals (convertWeight rounds to plate-friendly steps; a sum must not). */
export function exactWeight(value: number, from: Unit, to: Unit): number {
  if (from === to) return value;
  return from === "lb" ? value / LB_PER_KG : value * LB_PER_KG;
}
