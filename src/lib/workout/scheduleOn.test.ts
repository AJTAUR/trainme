import { describe, expect, it } from "vitest";
import { daysOf, scheduleBody } from "./scheduleOn";

const plan = { weekdays: [1, 3, 5], assignments: { 1: "a", 3: "b", 5: "a" } as Record<string, string> };

describe("scheduleBody", () => {
  it("lists the days a workout is on", () => expect(daysOf(plan, "a")).toEqual([1, 5]));
  it("adds a day and makes it a workout day", () => {
    expect(scheduleBody(plan, "b", [3, 6])).toEqual({ weekdays: [1, 3, 5, 6], assignments: { 1: "a", 3: "b", 5: "a", 6: "b" } });
  });
  it("a day the workout leaves becomes a rest day", () => {
    expect(scheduleBody(plan, "a", [1])).toEqual({ weekdays: [1, 3], assignments: { 1: "a", 3: "b" } });
  });
  it("choosing another workout's day takes it over", () => {
    expect(scheduleBody(plan, "a", [1, 3, 5])).toEqual({ weekdays: [1, 3, 5], assignments: { 1: "a", 3: "a", 5: "a" } });
  });
  it("works on an empty plan", () => {
    expect(scheduleBody({ weekdays: [], assignments: {} }, "a", [2])).toEqual({ weekdays: [2], assignments: { 2: "a" } });
  });
  it("choosing nothing from nothing leaves it empty", () => {
    expect(scheduleBody({ weekdays: [], assignments: {} }, "a", [])).toEqual({ weekdays: [], assignments: {} });
  });
});
