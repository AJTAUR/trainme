import { describe, it, expect } from "vitest";
import { isScheduled, localDate, plannedOn, validateScheduleChange, type ScheduleVersion } from "./schedule";

const versions: ScheduleVersion[] = [
  { effectiveFrom: "2026-12-01", weekdays: [0, 2, 4] },
  { effectiveFrom: "2026-12-15", weekdays: [1, 3, 5] },
];

describe("isScheduled", () => {
  it("uses v1 for dates before v2", () => {
    expect(isScheduled("2026-12-08", versions, [])).toBe(true); // Tue
    expect(isScheduled("2026-12-13", versions, [])).toBe(true); // Sun
    expect(isScheduled("2026-12-14", versions, [])).toBe(false); // Mon, still v1
  });
  it("uses v2 from its effectiveFrom", () => {
    expect(isScheduled("2026-12-15", versions, [])).toBe(false); // Tue
    expect(isScheduled("2026-12-16", versions, [])).toBe(true); // Wed
  });
  it("is unscheduled before the first version", () => {
    expect(isScheduled("2026-11-26", versions, [])).toBe(false); // Thu
  });
  it("does not depend on version array order", () => {
    expect(isScheduled("2026-12-08", [...versions].reverse(), [])).toBe(true);
  });
  it("overrides beat the pattern", () => {
    expect(isScheduled("2026-12-17", versions, [{ date: "2026-12-17", scheduled: true }])).toBe(true);
    expect(isScheduled("2026-12-16", versions, [{ date: "2026-12-16", scheduled: false }])).toBe(false);
  });
});

describe("localDate", () => {
  it("converts using the given timezone", () => {
    expect(localDate("2026-12-04T04:50:00Z", "America/New_York")).toBe("2026-12-03");
    expect(localDate("2026-12-04T04:50:00Z", "UTC")).toBe("2026-12-04");
  });
  it("handles the DST fall-back day", () => {
    expect(localDate("2026-11-01T05:30:00Z", "America/New_York")).toBe("2026-11-01");
  });
  it("keeps each timezone's own local date", () => {
    expect(localDate("2026-12-04T04:50:00Z", "America/Los_Angeles")).toBe("2026-12-03");
    expect(localDate("2026-12-04T09:00:00Z", "America/Los_Angeles")).toBe("2026-12-04");
    expect(localDate("2026-12-04T04:50:00Z", "Pacific/Auckland")).toBe("2026-12-04");
  });
});

describe("validateScheduleChange", () => {
  it("rejects past dates", () => {
    const r = validateScheduleChange({ date: "2026-12-08" }, "2026-12-09");
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
  });
  it("allows today and future", () => {
    expect(validateScheduleChange({ date: "2026-12-09" }, "2026-12-09").ok).toBe(true);
    expect(validateScheduleChange({ date: "2026-12-20" }, "2026-12-09").ok).toBe(true);
  });
});

describe("plannedOn", () => {
  const v = (effectiveFrom: string, weekdays: number[], assignments?: Record<string, string>) => ({ effectiveFrom, weekdays, assignments });
  // 2026-12-13 is a Sunday
  it("a weekday's assignment, from the version in force on that date", () => {
    const versions = [v("2026-11-01", [0], { 0: "old" }), v("2026-12-10", [0, 1], { 0: "new" })];
    expect(plannedOn("2026-12-06", versions, [])).toEqual({ scheduled: true, templateId: "old" });
    expect(plannedOn("2026-12-13", versions, [])).toEqual({ scheduled: true, templateId: "new" });
    expect(plannedOn("2026-12-14", versions, [])).toEqual({ scheduled: true, templateId: null });
    expect(plannedOn("2026-12-15", versions, [])).toEqual({ scheduled: false, templateId: null });
  });
  it("overrides win: cancelled, with their own workout, or falling back to the weekday's", () => {
    const versions = [v("2026-12-01", [0], { 0: "sun" })];
    const on = (o: { scheduled: boolean; templateId?: string }) => plannedOn("2026-12-13", versions, [{ date: "2026-12-13", ...o }]);
    expect(on({ scheduled: false, templateId: "x" })).toEqual({ scheduled: false, templateId: null });
    expect(on({ scheduled: true, templateId: "x" })).toEqual({ scheduled: true, templateId: "x" });
    expect(on({ scheduled: true })).toEqual({ scheduled: true, templateId: "sun" });
  });
  it("data without assignments is weekday-only, as before", () => {
    expect(plannedOn("2026-12-13", [v("2026-12-01", [0])], [])).toEqual({ scheduled: true, templateId: null });
    expect(plannedOn("2026-12-13", [], [])).toEqual({ scheduled: false, templateId: null });
  });
});
