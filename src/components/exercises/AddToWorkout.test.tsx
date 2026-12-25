import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AddToWorkout from "./AddToWorkout";

const stored = {
  id: "w1", name: "Full Body", kind: "main", durationMins: null, notes: null,
  sections: [
    { name: "Warm-up", repeats: 1, items: [{ exerciseId: "march", name: "March", trackingType: "timed", sets: [{ durationSec: 60 }] }] },
    { name: "Superset", repeats: 3, items: [{ exerciseId: "press", name: "Press", trackingType: "weighted_reps", sets: [{ reps: 10, weight: 50, unit: "kg" }] }] },
  ],
};
let put: { url: string; body: { sections: { name: string; items: { exerciseId: string; sets: unknown[] }[] }[] } } | null;
beforeEach(() => {
  put = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { put = { url, body: JSON.parse(init.body as string) }; return Response.json({}); }
    return Response.json([stored]);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const exercise = { id: "squat", name: "Squat", equipment: "barbell" };

describe("AddToWorkout", () => {
  it("adds the exercise to the chosen section with one PUT, keeping everything else", async () => {
    const onAdded = vi.fn();
    render(<AddToWorkout exercise={exercise} unit="lb" onClose={() => {}} onAdded={onAdded} />);
    fireEvent.click(await screen.findByRole("button", { name: /Full Body/ }));
    fireEvent.click(screen.getByRole("button", { name: /Superset/ }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("Added Squat to Full Body (Superset)."));
    expect(put!.url).toBe("/api/templates/w1");
    expect(put!.body.sections.map((s) => [s.name, s.items.map((i) => i.exerciseId)])).toEqual([["Warm-up", ["march"]], ["Superset", ["press", "squat"]]]);
    expect(put!.body.sections[1].items[0].sets).toEqual([{ reps: 10, weight: 50, unit: "kg" }]);
    expect(put!.body.sections[1].items[1].sets).toHaveLength(3);
  });

  it("can start a new section", async () => {
    const onAdded = vi.fn();
    render(<AddToWorkout exercise={exercise} unit="lb" onClose={() => {}} onAdded={onAdded} />);
    fireEvent.click(await screen.findByRole("button", { name: /Full Body/ }));
    fireEvent.click(screen.getByRole("button", { name: /New section/ }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(put!.body.sections.map((s) => s.name)).toEqual(["Warm-up", "Superset", "Section 3"]);
  });

  it("shows the server's error and stays open", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "PUT" ? Response.json({ error: "nope" }, { status: 400 }) : Response.json([stored]))));
    const onAdded = vi.fn();
    render(<AddToWorkout exercise={exercise} unit="lb" onClose={() => {}} onAdded={onAdded} />);
    fireEvent.click(await screen.findByRole("button", { name: /Full Body/ }));
    fireEvent.click(screen.getByRole("button", { name: /Warm-up/ }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("nope");
    expect(onAdded).not.toHaveBeenCalled();
  });
});
