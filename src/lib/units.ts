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
