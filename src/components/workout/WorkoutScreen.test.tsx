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
