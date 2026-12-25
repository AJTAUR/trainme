import { describe, expect, it } from "vitest";
import { addWeeks, longDateLabel, monthsBetween, weekDays, weekRangeLabel, weekStart, weeksBetween } from "./week";

describe("week math", () => {
  it("weekStart is the Sunday on or before the date", () => {
    expect(weekStart("2026-12-25")).toBe("2026-12-20"); // Friday
    expect(weekStart("2026-12-20")).toBe("2026-12-20"); // Sunday itself
    expect(weekStart("2026-12-26")).toBe("2026-12-20"); // Saturday
    expect(weekStart("2027-01-01")).toBe("2026-12-27"); // crosses the year
    expect(weekStart("2024-03-01")).toBe("2024-02-25"); // leap year
  });
  it("addWeeks moves by whole weeks across month and year boundaries", () => {
    expect(addWeeks("2026-12-20", 1)).toBe("2026-12-27");
    expect(addWeeks("2026-12-20", 2)).toBe("2027-01-03");
    expect(addWeeks("2026-12-20", -1)).toBe("2026-12-13");
    expect(addWeeks("2026-01-04", -1)).toBe("2025-12-28");
    expect(addWeeks("2026-12-20", 0)).toBe("2026-12-20");
    expect(addWeeks("2026-12-20", 26)).toBe("2027-06-20");
    expect(addWeeks("2026-12-20", -26)).toBe("2026-06-21");
  });
  it("weekDays lists Sun..Sat", () => {
    expect(weekDays("2026-12-27")).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
  it("weeksBetween counts weeks regardless of the weekday", () => {
    expect(weeksBetween("2026-12-25", "2027-01-05")).toBe(2);
    expect(weeksBetween("2026-12-25", "2026-12-20")).toBe(0);
    expect(weeksBetween("2026-12-25", "2026-12-19")).toBe(-1);
  });
  it("range label: same month, across months, across years", () => {
    expect(weekRangeLabel("2026-12-20")).toBe("Dec 20 – 26");
    expect(weekRangeLabel("2026-12-27")).toBe("Dec 27 – Jan 2");
    expect(weekRangeLabel("2026-12-28")).toBe("Dec 28 – Jan 3");
    expect(weekRangeLabel("2026-01-25")).toBe("Jan 25 – 31");
    expect(weekRangeLabel("2026-03-01")).toBe("Mar 1 – 7");
  });
  it("long date label", () => {
    expect(longDateLabel("2026-12-25")).toBe("Friday, December 25");
    expect(longDateLabel("2027-01-03")).toBe("Sunday, January 3");
  });
  it("monthsBetween lists each month touched once", () => {
    expect(monthsBetween("2026-12-13", "2027-01-09")).toEqual(["2026-12", "2027-01"]);
    expect(monthsBetween("2026-12-06", "2026-12-26")).toEqual(["2026-12"]);
  });
});
