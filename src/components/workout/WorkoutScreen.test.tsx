import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const begin = vi.fn();
vi.mock("@/hooks/useActiveWorkout", () => ({
  useActiveWorkout: () => ({ workout: null, loaded: true, storageFailed: false, staleClosed: null, begin, apply: vi.fn() }),
}));
vi.mock("@/components/WakeLockProvider", () => ({
  useWakeLockControl: () => ({ held: false, warning: null, retry: vi.fn(), activate: vi.fn(), stop: vi.fn() }),
}));
vi.mock("@/lib/workout/beep", () => ({ primeAudio: vi.fn() }));

import { WorkoutScreen } from "./WorkoutScreen";

const template = {
  id: "t1", name: "Push",
  items: [{ exerciseId: "bench", trackingType: "weighted_reps", sets: 1, reps: 5, weight: 50, unit: "kg" }],
};

beforeEach(() => {
  begin.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/settings")) return Response.json({ units: "kg", timezone: "Asia/Tokyo", restDefaultSec: 90, autoRest: true });
    if (url.startsWith("/api/templates")) return Response.json([template]);
    return Response.json([]);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("WorkoutScreen settings wiring", () => {
  it("starts the session in the settings timezone, not the device zone", async () => {
    render(<WorkoutScreen />);
    const start = await screen.findByRole("button", { name: "Start" });
    await new Promise((r) => setTimeout(r, 20)); // settings response
    fireEvent.click(start);
    await waitFor(() => expect(begin).toHaveBeenCalled());
    expect(begin.mock.calls[0][0].session.timezone).toBe("Asia/Tokyo");
  });
});

describe("WorkoutScreen offline templates", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the last good template list on this phone", async () => {
    render(<WorkoutScreen />);
    await screen.findByRole("button", { name: "Start" });
    await waitFor(() => expect(JSON.parse(localStorage.getItem("trainme.templates") ?? "null")).toEqual([template]));
  });

  it("offers Start from the saved list when the network fails", async () => {
    localStorage.setItem("trainme.templates", JSON.stringify([template]));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<WorkoutScreen />);
    const start = await screen.findByRole("button", { name: "Start" });
    expect(screen.getByText(/offline.*saved on this phone/i)).toBeInTheDocument();
    expect(screen.queryByText(/Could not load workouts/)).toBeNull();
    fireEvent.click(start);
    await waitFor(() => expect(begin).toHaveBeenCalled());
    expect(begin.mock.calls[0][0].exercises[0].snapshot.exerciseId).toBe("bench");
  });

  it("uses the saved exercise names when starting offline", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/templates")) return Response.json([template]);
      if (url.startsWith("/api/exercises")) return Response.json([{ id: "bench", name: "Bench Press", equipment: "barbell", primaryMuscles: ["chest"], imageUrls: [], mediaUrl: null }]);
      return Response.json({});
    }));
    render(<WorkoutScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Start" }));
    await waitFor(() => expect(begin).toHaveBeenCalledTimes(1));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<WorkoutScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Start" }));
    await waitFor(() => expect(begin).toHaveBeenCalledTimes(2));
    expect(begin.mock.calls[1][0].exercises[0].snapshot.name).toBe("Bench Press");
  });
});
