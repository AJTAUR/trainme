import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import HomeScreen from "./HomeScreen";

const TODAY = "2026-12-10"; // Thursday (4)
const streak = { current: 2, longest: 5, total: 9, daysSinceLastMiss: null, bonus: 0 };
type Setup = { versions?: { effectiveFrom: string; weekdays: number[] }[]; overrides?: { date: string; scheduled: boolean }[]; sessions?: unknown[]; templates?: unknown[] };
let calls: { url: string; init?: RequestInit }[];
let postFails = false;

function mock({ versions = [{ effectiveFrom: "2026-12-01", weekdays: [4] }], overrides = [], sessions = [], templates = [{ id: "t1", name: "A", items: [] }] }: Setup) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (init?.method === "POST" && postFails) return { ok: false, status: 500, json: async () => ({ error: "boom" }) } as Response;
    const body = url.startsWith("/api/schedule") ? { versions, overrides, today: TODAY, timezone: "UTC" }
      : url.startsWith("/api/streak") ? streak
      : url.startsWith("/api/sessions") ? sessions
      : templates;
    return { ok: true, status: 200, json: async () => body } as Response;
  }));
}
beforeEach(() => { localStorage.clear(); postFails = false; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("HomeScreen", () => {
  it("scheduled and not done: big Start linking straight to the only template", async () => {
    mock({});
    render(<HomeScreen />);
    const link = await screen.findByRole("link", { name: /start workout/i });
    expect(link.getAttribute("href")).toBe("/workout?start=t1");
    expect(screen.getByText(/current/i)).toBeTruthy();
  });

  it("several templates: Start links to /workout", async () => {
    mock({ templates: [{ id: "a", name: "A", items: [] }, { id: "b", name: "B", items: [] }] });
    render(<HomeScreen />);
    expect((await screen.findByRole("link", { name: /start workout/i })).getAttribute("href")).toBe("/workout");
  });

  it("completed today shows Done and no Start", async () => {
    mock({ sessions: [{ id: "s", status: "completed", startedAt: "2026-12-10T08:00:00.000Z", endedAt: "2026-12-10T09:00:00.000Z", pausedMs: 0, timezone: "UTC", durationMs: 3600000, setCount: 9, exerciseNames: ["Squat"] }] });
    render(<HomeScreen />);
    expect(await screen.findByText(/workout done/i)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /start workout/i })).toBeNull();
  });

  it("rest day shows Rest day and Train anyway", async () => {
    mock({ versions: [{ effectiveFrom: "2026-12-01", weekdays: [1] }] });
    render(<HomeScreen />);
    expect(await screen.findByText(/rest day/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /train anyway/i }).getAttribute("href")).toBe("/workout?start=t1");
  });

  it("no schedule yet: first-run prompt with nothing preselected, no streak", async () => {
    mock({ versions: [] });
    render(<HomeScreen />);
    expect(await screen.findByText(/choose your workout days/i)).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/ })) {
      expect(b.getAttribute("aria-pressed")).toBe("false");
    }
    expect(screen.queryByText(/current/i)).toBeNull();
  });

  it("weekly days editor posts the selected weekdays and shows the from-today notice", async () => {
    mock({ versions: [] });
    render(<HomeScreen />);
    await screen.findByText(/choose your workout days/i);
    fireEvent.click(screen.getByRole("button", { name: "Mon" }));
    fireEvent.click(screen.getByRole("button", { name: "Thu" }));
    expect(screen.getByText(/applies from today/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^save/i }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(post.url).toMatch(/^\/api\/schedule/);
    expect(JSON.parse(post.init!.body as string)).toEqual({ weekdays: [1, 4] });
  });

  it("tapping a future day selects it; Plan this day posts an override", async () => {
    mock({});
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    fireEvent.click(screen.getByRole("button", { name: /Fri 2026-12-11/ }));
    expect(calls.some((c) => c.init?.method === "POST")).toBe(false); // selecting alone changes nothing
    expect(screen.getByRole("button", { name: /Fri 2026-12-11/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "Friday, December 11" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /start workout/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /plan this day/i }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.init?.method === "POST")!.init!.body as string)).toEqual({ override: { date: "2026-12-11", scheduled: true } });
  });

  it("a planned future day shows the planned workout and Unplan posts scheduled:false", async () => {
    mock({ versions: [{ effectiveFrom: "2026-12-01", weekdays: [4, 6] }] });
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    fireEvent.click(screen.getByRole("button", { name: /Sat 2026-12-12/ }));
    expect(screen.getByText(/^Planned ·/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /unplan this day/i }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.init?.method === "POST")!.init!.body as string)).toEqual({ override: { date: "2026-12-12", scheduled: false } });
  });

  it("a past day shows what happened (missed / done) and has no plan button", async () => {
    mock({
      versions: [{ effectiveFrom: "2026-12-01", weekdays: [1, 2, 4] }],
      sessions: [{ id: "s", status: "completed", startedAt: "2026-12-07T08:00:00.000Z", endedAt: null, pausedMs: 0, timezone: "UTC", durationMs: 1800000, setCount: 7, exerciseNames: ["Squat"] }],
    });
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    fireEvent.click(screen.getByRole("button", { name: /Tue 2026-12-08/ }));
    expect(screen.getByText("Missed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /plan this day/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Mon 2026-12-07/ }));
    expect(screen.getByText("Workout done")).toBeTruthy();
    expect(screen.getByText("30:00 · 7 sets")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Thu 2026-12-10/ }));
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
  });

  it("chevrons move by a week; the Today chip appears and jumps back", async () => {
    mock({});
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    expect(screen.getByText("Dec 6 – 12")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByText("Dec 13 – 19")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sun 2026-12-13/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    fireEvent.click(screen.getByRole("button", { name: /Fri 2026-12-18/ }));
    expect(screen.getByRole("heading", { name: "Friday, December 18" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByText("Dec 6 – 12")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Thu 2026-12-10/ }).getAttribute("aria-current")).toBe("date");
    expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
  });

  it("older weeks load done days from the month calendar when sessions are paged out", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, status: "completed", startedAt: `2026-12-${String(9 - (i % 3)).padStart(2, "0")}T08:00:00.000Z`, endedAt: null, pausedMs: 0, timezone: "UTC", durationMs: 1000, setCount: 1, exerciseNames: [] }));
    mock({ versions: [{ effectiveFrom: "2026-01-01", weekdays: [1, 4] }], sessions: many });
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/sessions/calendar")) { calls.push({ url }); return { ok: true, status: 200, json: async () => ({ completed: ["2026-11-23"], abandoned: [] }) } as Response; }
      return base(url, init);
    }));
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    await waitFor(() => expect(calls.some((c) => c.url === "/api/sessions/calendar?month=2026-11")).toBe(true));
  });

  it("Move Workouts sends ONE move request, disables already-scheduled days", async () => {
    mock({ versions: [{ effectiveFrom: "2026-12-01", weekdays: [4, 6] }] }); // Thu today, Sat scheduled
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    fireEvent.click(screen.getByRole("button", { name: /move workouts/i }));
    expect((screen.getByRole("button", { name: /12-12.*already scheduled/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "12-11" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    const posts = calls.filter((c) => c.init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0].init!.body as string)).toEqual({ move: { from: "2026-12-10", to: "2026-12-11" } });
  });

  it("a failed move shows the error and reloads server state", async () => {
    mock({});
    render(<HomeScreen />);
    await screen.findByRole("link", { name: /start workout/i });
    const before = calls.length;
    postFails = true;
    fireEvent.click(screen.getByRole("button", { name: /move workouts/i }));
    fireEvent.click(screen.getByRole("button", { name: "12-11" }));
    expect((await screen.findAllByText("boom")).length).toBeGreaterThan(0);
    await waitFor(() => expect(calls.slice(before).some((c) => c.url.startsWith("/api/schedule") && !c.init?.method)).toBe(true));
  });

  it("last workout line uses the session's local date and the card shows bonus count", async () => {
    mock({ sessions: [{ id: "s", status: "completed", startedAt: "2026-12-09T02:00:00.000Z", endedAt: null, pausedMs: 0, timezone: "America/New_York", durationMs: 60000, setCount: 3, exerciseNames: [] }] });
    render(<HomeScreen />);
    expect(await screen.findByText(/Last workout: 2026-12-08/)).toBeTruthy();
    expect(screen.getByText(/Bonus workouts: 0/)).toBeTruthy();
  });
});

describe("HomeScreen with assigned workouts", () => {
  const card = (id: string, name: string) => ({
    id, name, kind: "main", minutes: 45, minutesEstimated: false, exerciseCount: 6,
    equipment: [{ id: "dumbbells", label: "Dumbbells" }, { id: "bench", label: "Bench" }],
  });
  function mockPlanned(days: unknown[], goal: string | null = null) {
    mock({});
    const base = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/workouts/upcoming")) return { ok: true, status: 200, json: async () => ({ today: TODAY, days }) } as Response;
      if (url.startsWith("/api/settings")) return { ok: true, status: 200, json: async () => ({ units: "lb", timezone: "UTC", restDefaultSec: 60, autoRest: false, goal }) } as Response;
      return base(url, init);
    }));
  }

  it("shows the assigned workout: name, minutes, equipment, preview link and its own Start", async () => {
    mockPlanned([{ date: TODAY, scheduled: true, workouts: [card("w1", "Upper Body")] }]);
    render(<HomeScreen />);
    expect(await screen.findByText("Upper Body")).toBeTruthy();
    expect(screen.getByText(/45 mins · 6 exercises/)).toBeTruthy();
    expect(screen.getByText("Dumbbells")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Upper Body, preview/ }).getAttribute("href")).toBe("/workouts/w1");
    expect(screen.getByRole("link", { name: /start workout/i }).getAttribute("href")).toBe("/workout?start=w1");
  });

  it("rest day text, Move Workouts and the Extras / Backups shortcuts", async () => {
    mock({ versions: [{ effectiveFrom: "2026-12-01", weekdays: [1] }] });
    render(<HomeScreen />);
    expect(await screen.findByText("No workouts scheduled today. Take time to rest and recharge.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Extras" }).getAttribute("href")).toBe("/workouts?tab=extras");
    expect(screen.getByRole("link", { name: "Backups" }).getAttribute("href")).toBe("/workouts?tab=backups");
  });

  it("the goal card shows the saved goal", async () => {
    mockPlanned([], "Run a 10k in spring");
    render(<HomeScreen />);
    expect(await screen.findByText("Run a 10k in spring")).toBeTruthy();
  });
});
