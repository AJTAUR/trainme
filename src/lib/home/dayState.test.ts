import { describe, expect, it } from "vitest";
import { abandonedDates, completedDates, dayState } from "./dayState";

const versions = [{ effectiveFrom: "2026-12-01", weekdays: [1, 3] }]; // Mon, Wed
const s = (status: string, startedAt: string) => ({ status, startedAt, timezone: "UTC" });

describe("dayState", () => {
  const credited = completedDates([s("completed", "2026-12-07T10:00:00Z"), s("abandoned", "2026-12-09T10:00:00Z"), s("completed", "2026-12-08T10:00:00Z")]);
  it("classifies days", () => {
    expect(dayState("2026-12-07", "2026-12-10", versions, [], credited)).toBe("done");
    expect(dayState("2026-12-08", "2026-12-10", versions, [], credited)).toBe("bonus");
    expect(dayState("2026-12-09", "2026-12-10", versions, [], credited)).toBe("missed"); // abandoned does not count
    expect(dayState("2026-12-10", "2026-12-10", versions, [{ date: "2026-12-10", scheduled: true }], credited)).toBe("scheduled");
    expect(dayState("2026-12-11", "2026-12-10", versions, [], credited)).toBe("rest");
  });
  it("abandonedDates", () => {
    expect([...abandonedDates([s("abandoned", "2026-12-09T10:00:00Z")])]).toEqual(["2026-12-09"]);
  });
});
