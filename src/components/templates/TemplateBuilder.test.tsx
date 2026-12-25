import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn(), replace: vi.fn() }) }));
import { TemplateBuilder } from "./TemplateBuilder";

const plank = { id: "plank", name: "Plank", primaryMuscles: ["abdominals"], equipment: "body only", imageUrls: [], mediaUrl: null };
const press = { id: "press", name: "Press", primaryMuscles: ["chest"], equipment: "machine", imageUrls: [], mediaUrl: null };
const stored = {
  id: "t1", name: "Upper", kind: "main", durationMins: null, notes: null, estimatedMinutes: 15, equipment: [], items: [],
  sections: [
    { name: "Warm-up", repeats: 1, items: [{ exerciseId: "plank", name: "Plank", trackingType: "timed", sets: [{ durationSec: 30 }] }] },
    { name: "Superset", repeats: 3, items: [
      { exerciseId: "press", name: "Press", trackingType: "weighted_reps", note: "Slow", sets: [{ reps: 10, weight: 50, unit: "kg" }, { reps: 8, weight: 55, unit: "kg" }] },
    ] },
  ],
};
let settingsBody: unknown;
let sent: { method: string; url: string; body: Record<string, unknown> } | null;

beforeEach(() => {
  sent = null;
  push.mockReset();
  settingsBody = { units: "lb", timezone: "UTC", restDefaultSec: 60, autoRest: false, goal: null };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PUT") {
      sent = { method: init.method, url, body: JSON.parse(init.body as string) };
      return Response.json({ id: "t1" }, { status: init.method === "POST" ? 201 : 200 });
    }
    if (url.startsWith("/api/settings")) return Response.json(settingsBody);
    if (url.startsWith("/api/templates/")) return Response.json(stored);
    if (url.startsWith("/api/exercises")) return Response.json([plank, press]);
    return Response.json([]);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function addFirst(name: RegExp) {
  fireEvent.click(screen.getAllByRole("button", { name: "Add exercise" })[0]);
  const picker = await screen.findByRole("dialog", { name: "Add exercise" });
  fireEvent.click(await within(picker).findByRole("button", { name }));
}

describe("new workout", () => {
  it("creates a sectioned workout: name, kind, exercise, edited set, repeats", async () => {
    render(<TemplateBuilder id="new" />);
    fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "Core" } });
    fireEvent.click(screen.getByRole("button", { name: "Extra" }));
    await addFirst(/Plank/);
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timed" }));
    fireEvent.change(screen.getByLabelText("Set 1 seconds"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "More repeats" }));
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(sent).not.toBeNull());
    expect(sent).toMatchObject({ method: "POST", url: "/api/templates" });
    expect(sent!.body).toEqual({
      name: "Core", kind: "extra", durationMins: null, notes: null,
      sections: [{ name: "Workout", repeats: 2, items: [{ exerciseId: "plank", trackingType: "timed", sets: [{ durationSec: 45 }, { durationSec: 30 }, { durationSec: 30 }, { durationSec: 30 }] }] }],
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/workouts"));
  });

  it("shows inline validation and does not save", async () => {
    render(<TemplateBuilder id="new" />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Give this workout a name.")).toBeInTheDocument();
    expect(screen.getByText("Add at least one exercise.")).toBeInTheDocument();
    expect(sent).toBeNull();
  });

  it("new exercises follow the unit setting and weights are typed in that unit", async () => {
    settingsBody = { ...(settingsBody as object), units: "kg" };
    render(<TemplateBuilder id="new" />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "Push" } });
    await addFirst(/Press/);
    fireEvent.change(screen.getByLabelText("Set 1 weight (kg)"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(sent).not.toBeNull());
    expect((sent!.body.sections as { items: { sets: unknown[] }[] }[])[0].items[0].sets[0]).toEqual({ reps: 10, weight: 60, unit: "kg" });
  });

  it("adds and removes sections and reorders them", async () => {
    render(<TemplateBuilder id="new" />);
    fireEvent.click(screen.getByRole("button", { name: "Add section" }));
    fireEvent.change(screen.getByLabelText("Section 2 name"), { target: { value: "Finisher" } });
    fireEvent.click(screen.getByRole("button", { name: "Move section 2 up" }));
    expect((screen.getByLabelText("Section 1 name") as HTMLInputElement).value).toBe("Finisher");
    fireEvent.click(screen.getByRole("button", { name: "Delete section 1" }));
    expect(screen.queryByLabelText("Section 2 name")).toBeNull();
    expect((screen.getByLabelText("Section 1 name") as HTMLInputElement).value).toBe("Workout");
  });

  it("creates a custom exercise from the picker and adds it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/exercises/custom") return Response.json({ id: "custom_sled", name: "Sled Push", primaryMuscles: [], equipment: null, imageUrls: [], mediaUrl: null }, { status: 201 });
      if (url.startsWith("/api/settings")) return Response.json(settingsBody);
      void init;
      return Response.json([]);
    }));
    render(<TemplateBuilder id="new" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add exercise" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: /Create custom exercise/ }));
    fireEvent.change(screen.getByLabelText("Exercise name"), { target: { value: "Sled Push" } });
    fireEvent.click(within(screen.getByRole("dialog", { name: "Add exercise" })).getByRole("button", { name: "Create" }));
    expect(await screen.findByLabelText("Set 1 reps")).toBeInTheDocument();
    expect(screen.getAllByText("Sled Push").length).toBeGreaterThan(0);
  });
});

describe("edit mode", () => {
  it("loads every section, exercise and set and applies everything in ONE PUT", async () => {
    render(<TemplateBuilder id="t1" />);
    expect(await screen.findByDisplayValue("Upper")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    expect((screen.getByLabelText("Set 2 weight (kg)") as HTMLInputElement).value).toBe("55");
    fireEvent.change(screen.getByLabelText("Set 2 reps"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate set 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Move section 2 up" }));
    fireEvent.change(screen.getByLabelText("Note for Press"), { target: { value: "Pause at the bottom" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(sent).not.toBeNull());
    const calls = (fetch as unknown as { mock: { calls: [string, RequestInit?][] } }).mock.calls.filter((c) => c[1]?.method);
    expect(calls).toHaveLength(1);
    expect(sent).toMatchObject({ method: "PUT", url: "/api/templates/t1" });
    expect(sent!.body.sections).toEqual([
      { name: "Superset", repeats: 3, items: [{ exerciseId: "press", trackingType: "weighted_reps", note: "Pause at the bottom", sets: [
        { reps: 10, weight: 50, unit: "kg" }, { reps: 6, weight: 55, unit: "kg" }, { reps: 6, weight: 55, unit: "kg" },
      ] }] },
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "plank", trackingType: "timed", sets: [{ durationSec: 30 }] }] },
    ]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/workouts"));
  });

  it("closing with unsaved changes asks 'Discard changes?'; keep editing stays, discard leaves", async () => {
    render(<TemplateBuilder id="t1" />);
    await screen.findByDisplayValue("Upper");
    fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "Upper 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Discard changes?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard" }));
    expect(push).toHaveBeenCalledWith("/workouts");
  });

  it("closing without changes leaves at once", async () => {
    render(<TemplateBuilder id="t1" />);
    await screen.findByDisplayValue("Upper");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(push).toHaveBeenCalledWith("/workouts");
  });

  it("swapping keeps the sets", async () => {
    render(<TemplateBuilder id="t1" />);
    await screen.findByDisplayValue("Upper");
    fireEvent.click(screen.getByRole("button", { name: "Swap Plank" }));
    const picker = await screen.findByRole("dialog", { name: "Swap exercise" });
    fireEvent.click(await within(picker).findByRole("button", { name: /Press/ }));
    expect(screen.getAllByText("Press").length).toBeGreaterThan(1);
    expect(screen.queryByLabelText("Swap Plank")).toBeNull();
    expect((screen.getAllByLabelText("Set 1 seconds")[0] as HTMLInputElement).value).toBe("30");
  });

  it("an error from the server stays on screen", async () => {
    render(<TemplateBuilder id="t1" />);
    await screen.findByDisplayValue("Upper");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Unknown exercise in template" }, { status: 400 })));
    fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Unknown exercise in template")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
