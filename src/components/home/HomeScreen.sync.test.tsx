import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

const sync = { pending: 0 as number | null, dead: 0 as number | null, refresh: vi.fn(), retry: vi.fn(async () => {}), exportDead: vi.fn(async () => {}) };
vi.mock("@/components/SyncProvider", () => ({ useSyncStatus: () => sync }));

import HomeScreen from "./HomeScreen";

const TODAY = "2026-12-10";
let scheduleLoads = 0;

beforeEach(() => {
  scheduleLoads = 0;
  Object.assign(sync, { pending: 0, dead: 0 });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/schedule")) scheduleLoads++;
    const body = url.startsWith("/api/schedule") ? { versions: [{ effectiveFrom: "2026-12-01", weekdays: [4] }], overrides: [], today: TODAY, timezone: "UTC" }
      : url.startsWith("/api/streak") ? { current: 0, longest: 0, total: 0, daysSinceLastMiss: null, bonus: 0 }
      : url.startsWith("/api/sessions") ? []
      : [{ id: "t1", name: "A", items: [] }];
    return { ok: true, status: 200, json: async () => body } as Response;
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("HomeScreen sync awareness", () => {
  it("shows the syncing chip in the Today card while a finished workout waits to upload", async () => {
    sync.pending = 2;
    render(<HomeScreen />);
    const today = await screen.findByRole("region", { name: "Today" });
    expect(today).toHaveTextContent("Workout saved on this phone, syncing…");
  });

  it("shows no chip when everything is synced", async () => {
    render(<HomeScreen />);
    await screen.findByRole("region", { name: "Today" });
    expect(screen.queryByText(/syncing/)).toBeNull();
    expect(screen.queryByText("Synced")).toBeNull();
  });

  it("keeps Retry and Export when rows need attention", async () => {
    sync.dead = 1;
    render(<HomeScreen />);
    await screen.findByRole("region", { name: "Today" });
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("reloads when the queue drains (pending 1 -> 0)", async () => {
    sync.pending = 1;
    const { rerender } = render(<HomeScreen />);
    await screen.findByRole("region", { name: "Today" });
    expect(scheduleLoads).toBe(1);
    sync.pending = 0;
    rerender(<HomeScreen />);
    await waitFor(() => expect(scheduleLoads).toBe(2));
    expect(screen.queryByText(/syncing/)).toBeNull();
  });

  it("reloads when the app becomes visible again", async () => {
    render(<HomeScreen />);
    await screen.findByRole("region", { name: "Today" });
    expect(scheduleLoads).toBe(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(scheduleLoads).toBe(2));
  });

  it("does not reload on hide", async () => {
    render(<HomeScreen />);
    await screen.findByRole("region", { name: "Today" });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await new Promise((r) => setTimeout(r, 20));
    expect(scheduleLoads).toBe(1);
  });
});
