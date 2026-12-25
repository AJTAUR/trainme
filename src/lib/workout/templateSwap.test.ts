import { describe, expect, it } from "vitest";
import type { TemplateItem } from "@/lib/templates";
import { swapTemplateItem } from "./templateSwap";

const items: TemplateItem[] = [
  { exerciseId: "bench", trackingType: "weighted_reps", sets: 3, reps: 8, weight: 135, unit: "lb" },
  { exerciseId: "plank", trackingType: "timed", sets: 2, durationSec: 45, unit: "kg" },
  { exerciseId: "fly", trackingType: "weighted_reps", sets: 4, reps: 12, weight: 25, unit: "lb" },
];

describe("swapTemplateItem", () => {
  it("same tracking type: replaces only the exercise id, keeping sets, reps and weight", () => {
    const before = structuredClone(items);
    const out = swapTemplateItem(items, 2, "fly", "db_fly", "weighted_reps");
    expect(out).toEqual([items[0], items[1], { ...items[2], exerciseId: "db_fly" }]);
    expect(items).toEqual(before); // input untouched
  });

  it("type change: type-appropriate fields, same set count and unit, other items untouched", () => {
    const out = swapTemplateItem(items, 1, "plank", "bench_dips", "weighted_reps")!;
    expect(out[1]).toEqual({ exerciseId: "bench_dips", trackingType: "weighted_reps", sets: 2, reps: 10, weight: 0, unit: "kg" });
    expect(out[0]).toBe(items[0]);
    expect(out[2]).toBe(items[2]);
    expect(swapTemplateItem(items, 0, "bench", "plank2", "timed")![0]).toEqual({ exerciseId: "plank2", trackingType: "timed", sets: 3, durationSec: 30, unit: "lb" });
  });

  it("the new exercise keeps its section and note, also when the type changes", () => {
    const place = { section: "Superset", sectionPosition: 1, sectionRepeats: 3, note: "Slow" };
    const list = items.map((i) => ({ ...i, ...place }));
    expect(swapTemplateItem(list, 1, "plank", "dips", "weighted_reps")![1]).toMatchObject({ exerciseId: "dips", ...place });
    expect(swapTemplateItem(list, 2, "fly", "db_fly", "weighted_reps")![2]).toMatchObject({ exerciseId: "db_fly", ...place });
  });

  it("refuses when the saved workout changed since the start (position gone or another exercise there)", () => {
    expect(swapTemplateItem(items, 5, "fly", "x", "weighted_reps")).toBeNull();
    expect(swapTemplateItem(items, 0, "fly", "x", "weighted_reps")).toBeNull();
    expect(swapTemplateItem(items, 0, undefined, "x", "weighted_reps")).toBeNull();
  });
});
