import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteWorkout, duplicateWorkout, planNotice } from "./clientApi";

afterEach(() => vi.unstubAllGlobals());

describe("planNotice", () => {
  it("says nothing when the plan was untouched", () => expect(planNotice([])).toBeNull());
  it("names one day", () => expect(planNotice(["Sun"])).toBe("Removed from Sun. That day is now a rest day."));
  it("names several days", () => expect(planNotice(["Mon", "Wed", "Fri"])).toBe("Removed from Mon, Wed and Fri. Those days are now rest days."));
});

describe("deleteWorkout", () => {
  it("returns the weekdays that lost it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, removedFromPlan: ["Sun"] })));
    expect(await deleteWorkout("a")).toEqual({ removedFromPlan: ["Sun"] });
  });
  it("treats 404 as already deleted and surfaces other errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    expect(await deleteWorkout("a")).toEqual({ removedFromPlan: [] });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "update_required" }, { status: 409 })));
    await expect(deleteWorkout("a")).rejects.toThrow("TrainMe needs a quick update. Open Settings, then App updates.");
  });
});

describe("duplicateWorkout", () => {
  it("posts the same sections as '<name> copy'", async () => {
    let posted: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted = JSON.parse(init.body as string); return Response.json({ id: "n" }, { status: 201 }); }
      return Response.json({
        id: "a", name: "Upper", kind: "extra", durationMins: 30, notes: null,
        sections: [{ name: "Main", repeats: 2, items: [{ exerciseId: "x", trackingType: "weighted_reps", note: "slow", sets: [{ reps: 10, weight: 50, unit: "lb" }, { reps: 8, weight: 55, unit: "lb" }] }] }],
      });
    }));
    await duplicateWorkout("a");
    expect(posted).toMatchObject({ name: "Upper copy", kind: "extra", durationMins: 30, sections: [{ name: "Main", repeats: 2 }] });
  });
});
