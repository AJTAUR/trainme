import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import HistoryScreen from "./HistoryScreen";

const marks = () => [...document.querySelectorAll("[data-mark]")].map((e) => e.getAttribute("data-mark"));
const sess = (id: string, status: string, startedAt: string) => ({
  id, status, startedAt, endedAt: startedAt, pausedMs: 0, timezone: "UTC", durationMs: 125000, setCount: 6, exerciseNames: ["Squat", "Bench"],
});
const detail = {
  ...sess("a", "completed", "2026-12-08T10:00:00.000Z"),
  exercises: [{ id: "e", position: 0, name: "Squat", trackingType: "weighted_reps", swappedOut: false, label: "Squat",
    sets: [{ setNumber: 1, actualReps: 5, actualWeight: 100, unit: "kg", durationSec: null, distance: null }] }],
};
let deleted = false;
let calendar = { completed: ["2026-12-01"], abandoned: [] as string[] };
let calendarGate: Promise<void> | null = null;
function mock() {
  deleted = false;
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    let body: unknown = {};
    if (url.startsWith("/api/schedule")) body = { versions: [{ effectiveFrom: "2026-12-01", weekdays: [1, 2, 3] }], overrides: [], today: "2026-12-10", timezone: "UTC" };
    else if (url === "/api/sessions/a" && init?.method === "DELETE") { deleted = true; body = { ok: true }; }
    else if (url === "/api/sessions/a") body = detail;
    else if (url.startsWith("/api/sessions/calendar")) {
      if (calendarGate) await calendarGate;
      body = calendar;
    }
    else if (url.startsWith("/api/sessions")) body = deleted ? [] : [sess("a", "completed", "2026-12-08T10:00:00.000Z"), sess("b", "abandoned", "2026-12-09T10:00:00.000Z")];
    return { ok: true, status: 200, json: async () => body } as Response;
  }));
}
afterEach(() => { calendarGate = null; calendar = { completed: ["2026-12-01"], abandoned: [] }; cleanup(); vi.unstubAllGlobals(); });

describe("HistoryScreen", () => {
  it("lists sessions with duration and marks abandoned as Not counted", async () => {
    mock();
    render(<HistoryScreen />);
    expect(await screen.findAllByText("2:05")).toHaveLength(2);
    expect(screen.getByText(/not counted/i)).toBeTruthy();
  });

  it("opens details with the stored unit and deletes after confirm", async () => {
    mock();
    render(<HistoryScreen />);
    fireEvent.click((await screen.findAllByRole("button", { name: /Squat, Bench/ }))[0]);
    expect(await screen.findByText(/100 kg × 5/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /delete workout/i }));
    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() => expect(screen.queryByText(/100 kg/)).toBeNull());
  });

  it("paints no day missed before the month data loads, then uses the calendar endpoint", async () => {
    mock();
    let release!: () => void;
    calendarGate = new Promise<void>((r) => { release = r; });
    render(<HistoryScreen />);
    await screen.findAllByText("2:05");
    expect(marks()).not.toContain("missed");
    release();
    await waitFor(() => expect(screen.getByLabelText("2026-12-01: completed")).toBeTruthy());
    expect(screen.getByLabelText("2026-12-02: missed")).toBeTruthy();
  });

  it("a scheduled past day with only an abandoned session is missed, with an abandoned indicator", async () => {
    mock();
    calendar = { completed: [], abandoned: ["2026-12-02"] };
    render(<HistoryScreen />);
    const cell = await screen.findByLabelText(/2026-12-02: missed/);
    expect(cell.getAttribute("data-abandoned")).toBe("true");
  });
});
