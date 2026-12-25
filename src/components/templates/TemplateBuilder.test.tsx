import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { TemplateBuilder } from "./TemplateBuilder";

const plank = { id: "plank", name: "Plank", primaryMuscles: ["abdominals"], equipment: null, imageUrls: [], mediaUrl: null };
let settingsBody: unknown = [];
let posted: { name: string; items: Record<string, unknown>[] } | null;

beforeEach(() => {
  posted = null;
  settingsBody = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ id: "x" }), { status: 201 });
    }
    if (String(url).startsWith("/api/settings")) return new Response(JSON.stringify(settingsBody), { status: 200 });
    return new Response(JSON.stringify(String(url).startsWith("/api/exercises") ? [plank] : []), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function addPlank() {
  render(<TemplateBuilder id="new" />);
  fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "Core" } });
  fireEvent.click(screen.getByText("Add exercise"));
  fireEvent.click(await screen.findByRole("button", { name: /Plank/ }));
}

describe("TemplateBuilder tracking types", () => {
  it("Timed shows Secs and saves durationSec without reps/weight", async () => {
    await addPlank();
    expect(screen.queryByLabelText("Secs")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Timed" }));
    expect(screen.getByLabelText("Secs")).toHaveValue("30");
    expect(screen.queryByLabelText("Reps")).toBeNull();
    expect(screen.queryByLabelText("Weight")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted!.items[0]).toEqual({ exerciseId: "plank", trackingType: "timed", sets: 3, unit: "lb", durationSec: 30 });
  });

  it("Bodyweight hides weight; switching back to Weighted restores defaults", async () => {
    await addPlank();
    fireEvent.click(screen.getByRole("button", { name: "Bodyweight" }));
    expect(screen.queryByLabelText("Weight")).toBeNull();
    expect(screen.getByLabelText("Reps")).toHaveValue("10");
    fireEvent.click(screen.getByRole("button", { name: "Weighted" }));
    expect(screen.getByLabelText("Weight")).toHaveValue("0");
    expect(screen.getByLabelText("Reps")).toHaveValue("10");
    expect(screen.queryByLabelText("Secs")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted!.items[0]).toMatchObject({ trackingType: "weighted_reps", reps: 10, weight: 0 });
    expect(posted!.items[0]).not.toHaveProperty("durationSec");
  });
});

describe("TemplateBuilder units", () => {
  it("new items use the unit from settings", async () => {
    settingsBody = { units: "kg", timezone: "UTC", restDefaultSec: 60, autoRest: false };
    render(<TemplateBuilder id="new" />);
    await new Promise((r) => setTimeout(r, 10)); // let the settings response land
    fireEvent.change(screen.getByLabelText("Workout name"), { target: { value: "Core" } });
    fireEvent.click(screen.getByText("Add exercise"));
    fireEvent.click(await screen.findByRole("button", { name: /Plank/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(posted!.items[0]).toMatchObject({ unit: "kg" });
  });
});

it("editing a sectioned workout keeps each exercise's section, note and per-set targets", async () => {
  const place = { section: "Superset", sectionPosition: 1, sectionRepeats: 3, note: "Slow" };
  const items = [
    { exerciseId: "plank", trackingType: "timed", sets: 2, durationSec: 30, unit: "lb", ...place, setsDetail: [{ durationSec: 30 }, { durationSec: 45 }] },
    { exerciseId: "plank", trackingType: "timed", sets: 1, durationSec: 30, unit: "lb", ...place },
  ];
  let put: { items: unknown[] } | null = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") put = JSON.parse(init.body as string);
    if (url.startsWith("/api/templates")) return Response.json(init ? {} : [{ id: "t", name: "Core", items }]);
    return Response.json(url.startsWith("/api/exercises") ? [plank] : {});
  }));
  render(<TemplateBuilder id="t" />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Bodyweight" }))[1]);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(put).not.toBeNull());
  expect(put!.items).toEqual([items[0], { exerciseId: "plank", trackingType: "bodyweight_reps", sets: 1, reps: 10, unit: "lb", ...place }]);
});
