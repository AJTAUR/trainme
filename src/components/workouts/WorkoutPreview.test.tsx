import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, back: vi.fn() }) }));
import WorkoutPreview from "./WorkoutPreview";

const template = {
  id: "w1", name: "Full Body", kind: "main", durationMins: null, estimatedMinutes: 35, notes: "Keep it smooth", items: [{}, {}, {}],
  equipment: [{ id: "bench", label: "Bench" }, { id: "dumbbells", label: "Dumbbells", maxWeight: 40, unit: "lb" }, { id: "bodyweight", label: "Bodyweight" }],
  sections: [
    { name: "Warm-up", repeats: 1, items: [{ exerciseId: "march", name: "Slow March", trackingType: "timed", sets: [{ durationSec: 60 }], note: "Easy pace" }] },
    { name: "Superset", repeats: 3, items: [
      { exerciseId: "press", name: "Dumbbell Press", trackingType: "weighted_reps", sets: [{ reps: 10, weight: 100, unit: "lb" }, { reps: 8, weight: 100, unit: "lb" }] },
      { exerciseId: "pushup", name: "Push-up", trackingType: "bodyweight_reps", sets: [{ reps: 15 }] },
    ] },
  ],
};
let units = "lb";
let schedulePut: unknown;

beforeEach(() => {
  push.mockReset(); replace.mockReset(); units = "lb"; schedulePut = null;
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/templates/w1" && method === "GET") return Response.json(template);
    if (url === "/api/templates/w1" && method === "DELETE") return Response.json({ ok: true, removedFromPlan: ["Wed", "Fri"] });
    if (url.startsWith("/api/settings")) return Response.json({ units, timezone: "UTC", restDefaultSec: 60, autoRest: false, goal: null });
    if (url === "/api/schedule" && method === "GET") return Response.json({ versions: [{ effectiveFrom: "2026-12-01", weekdays: [1, 3], assignments: { 1: "other" } }], today: "2026-12-25", assignments: { 1: "other" } });
    if (url === "/api/schedule" && method === "PUT") { schedulePut = JSON.parse(init!.body as string); return Response.json({}); }
    if (url.startsWith("/api/exercises/press")) return Response.json({ id: "press", name: "Dumbbell Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], equipment: "dumbbell", imageUrls: [], mediaUrl: null, instructions: ["lie on a bench.", "press up."], category: "strength" });
    if (url.startsWith("/api/exercises")) return Response.json([]);
    if (url.startsWith("/api/history/last-sets")) return Response.json([{ setNumber: 1, actualReps: 9, actualWeight: 95, unit: "lb", durationSec: null }]);
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("WorkoutPreview", () => {
  it("renders equipment, grey section headers with a Repeats pill, and one line per set", async () => {
    render(<WorkoutPreview id="w1" />);
    expect(await screen.findByRole("heading", { name: "Equipment" })).toBeInTheDocument();
    expect(screen.getByText("Dumbbells up to 40 lbs")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Workout preview" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Warm-up" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Superset" })).toBeInTheDocument();
    expect(screen.getByText("Repeats 3 x")).toBeInTheDocument();
    expect(screen.queryByText("Repeats 1 x")).toBeNull();
    expect(screen.getByText("1:00")).toBeInTheDocument();
    expect(screen.getByText("10 reps with 100 lbs")).toBeInTheDocument();
    expect(screen.getByText("8 reps with 100 lbs")).toBeInTheDocument();
    expect(screen.getByText("15 reps")).toBeInTheDocument();
    expect(screen.getByText("Easy pace")).toBeInTheDocument();
    expect(screen.getByText("Keep it smooth")).toBeInTheDocument();
    expect(screen.getByText(/~35 mins · 3 exercises/)).toBeInTheDocument();
  });

  it("honours the kg setting for displayed weights", async () => {
    units = "kg";
    render(<WorkoutPreview id="w1" />);
    expect(await screen.findAllByText("10 reps with 45 kg")).toHaveLength(1);
  });

  it("the Start Workout button starts it through the existing flow", async () => {
    render(<WorkoutPreview id="w1" />);
    const start = await screen.findByRole("link", { name: "Start Workout" });
    expect(start).toHaveAttribute("href", "/workout?start=w1");
  });

  it("tapping an exercise opens the detail sheet: muscles, instructions, last time", async () => {
    render(<WorkoutPreview id="w1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Dumbbell Press, details" }));
    const sheet = await screen.findByRole("dialog", { name: "Dumbbell Press" });
    expect(await within(sheet).findByText("Lie on a bench.")).toBeInTheDocument();
    expect(within(sheet).getAllByText("chest").length).toBeGreaterThan(0);
    expect(within(sheet).getByText("triceps")).toBeInTheDocument();
    expect(await within(sheet).findByText("Set 1: 9 reps with 95 lbs")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the ⋯ menu offers Edit, Duplicate, Schedule on… and Delete", async () => {
    render(<WorkoutPreview id="w1" />);
    await screen.findByText("Equipment");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = await screen.findByRole("dialog", { name: "Full Body" });
    expect(within(sheet).getAllByRole("button").map((b) => b.textContent)).toEqual(["Edit", "Duplicate", "Schedule on…", "Delete", "Cancel"]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Edit" }));
    expect(push).toHaveBeenCalledWith("/templates/w1");
  });

  it("Delete asks first, then goes back to Workouts with the rest-day notice", async () => {
    render(<WorkoutPreview id="w1" />);
    await screen.findByText("Equipment");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Delete this workout?" });
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/workouts"));
    expect(sessionStorage.getItem("trainme.flash")).toBe("Removed from Wed and Fri. Those days are now rest days.");
  });

  it("Schedule on… writes assignments for the chosen weekdays", async () => {
    render(<WorkoutPreview id="w1" />);
    await screen.findByText("Equipment");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Schedule on…" }));
    const picker = await screen.findByRole("dialog", { name: "Schedule on…" });
    await waitFor(() => expect(within(picker).getByRole("button", { name: "Tuesday" })).not.toBeDisabled());
    fireEvent.click(within(picker).getByRole("button", { name: "Tuesday" }));
    fireEvent.click(within(picker).getByRole("button", { name: "Saturday" }));
    fireEvent.click(within(picker).getByRole("button", { name: "Save plan" }));
    expect(await screen.findByText("Scheduled on Tue, Sat.")).toBeInTheDocument();
    expect(schedulePut).toEqual({ weekdays: [1, 2, 3, 6], assignments: { 1: "other", 2: "w1", 6: "w1" } });
  });

  it("shows a message when the workout is gone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    render(<WorkoutPreview id="w1" />);
    expect(await screen.findByText("This workout no longer exists.")).toBeInTheDocument();
  });

  it("a failed load offers Try again", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/templates") && fail) return new Response("{}", { status: 500 });
      return url.startsWith("/api/templates") ? Response.json(template) : Response.json([]);
    }));
    render(<WorkoutPreview id="w1" />);
    expect(await screen.findByText("Could not load this workout.")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Workout preview" })).toBeInTheDocument();
  });
});
