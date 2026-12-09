import { describe, expect, it } from "vitest";
import { convertWeight, parseWeightInput } from "./units";

describe("convertWeight lb -> kg", () => {
  const cases: [number, number][] = [
    [5, 2], [10, 5], [15, 6], [20, 10], [25, 12],
    [35, 16], [45, 20], [135, 60], [225, 100],
  ];
  it.each(cases)("%s lb -> %s kg", (lb, kg) => {
    expect(convertWeight(lb, "lb", "kg")).toBe(kg);
  });
  it("decimal input yields whole result", () => {
    expect(convertWeight(22.5, "lb", "kg")).toBe(10);
  });
});

describe("convertWeight kg -> lb", () => {
  const cases: [number, number][] = [[10, 20], [20, 45], [60, 130]];
  it.each(cases)("%s kg -> %s lb", (kg, lb) => {
    expect(convertWeight(kg, "kg", "lb")).toBe(lb);
  });
});

describe("convertWeight edge cases", () => {
  it("same unit returns input unchanged", () => {
    expect(convertWeight(22.5, "lb", "lb")).toBe(22.5);
    expect(convertWeight(7.3, "kg", "kg")).toBe(7.3);
  });
  it("zero stays zero", () => {
    expect(Object.is(convertWeight(0, "lb", "kg"), 0)).toBe(true);
    expect(Object.is(convertWeight(0, "kg", "lb"), 0)).toBe(true);
  });
  it("never returns a negative result", () => {
    expect(convertWeight(-10, "lb", "kg")).toBe(0);
    expect(convertWeight(-10, "kg", "lb")).toBe(0);
  });
});

describe("parseWeightInput", () => {
  it("parses decimals", () => expect(parseWeightInput("22.5")).toBe(22.5));
  it("rejects non-numeric", () => expect(parseWeightInput("abc")).toBeNull());
  it("rejects negatives", () => expect(parseWeightInput("-5")).toBeNull());
});
