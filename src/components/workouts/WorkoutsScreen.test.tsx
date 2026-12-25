import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }) }));
import WorkoutsScreen, { HINT_KEY } from "./WorkoutsScreen";

const card = (id: string, name: string, over = {}) => ({
  id, name, kind: "main", minutes: 45, minutesEstimated: false, exerciseCount: 6,
  equipment: [{ id: "dumbbells", label: "Dumbbells" }, { id: "bench", label: "Bench" }], ...over,
});
type Calls = { url: string; method: string }[];
let calls: Calls;
let deleteBody: unknown;
let failList: boolean;

function respond(url: string, method: string): Response {
  if (method === "DELETE") return Response.json(deleteBody);
  if (url.startsWith("/api/workouts/upcoming")) {
    return Response.json({ today: "2026-12-25", days: [
      { date: "2026-12-25", scheduled: true, workouts: [card("w1", "Upper Body")] },
      { date: "2026-12-27", scheduled: true, workouts: [card("w2", "Lower Body", { minutesEstimated: true, minutes: 30 })] },
      { date: "2026-12-29", scheduled: true, workouts: [] },
    ] });
  }
  if (url.startsWith("/api/workouts?kind=main")) return Response.json([card("w3", "Mobility", { exerciseCount: 1 })]);
  if (url.startsWith("/api/workouts?kind=extra")) return Response.json([card("e1", "Core Extra")]);
  if (url.startsWith("/api/workouts?kind=backup")) return Response.json([]);
  if (url.startsWith("/api/sessions")) return Response.json([
    { id: "s1", status: "completed", startedAt: "2026-12-20T10:00:00Z", timezone: "UTC", durationMs: 2_700_000, setCount: 12, exerciseNames: ["Bench", "Squat", "Row"] },
    { id: "s2", status: "abandoned", startedAt: "2026-12-19T10:00:00Z", timezone: "UTC", durationMs: 1000, setCount: 1, exerciseNames: ["X"] },
  ]);
  return Response.json({});
}

beforeEach(() => {
  calls = [];
  deleteBody = { ok: true, removedFromPlan: ["Sun"] };
  failList = false;
  push.mockReset();
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method });
    if (failList && method === "GET") return new Response("{}", { status: 500 });
    return respond(url, method);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const surfaceOf = (name: string) => screen.getAllByText(name)[0].closest("[data-row-surface]") as HTMLElement;
const swipeLeft = (el: HTMLElement) => {
  fireEvent.pointerDown(el, { clientX: 300, clientY: 100, pointerId: 1, pointerType: "touch", button: 0 });
  fireEvent.pointerMove(el, { clientX: 200, clientY: 100, pointerId: 1, pointerType: "touch" });
  fireEvent.pointerUp(el, { pointerId: 1, pointerType: "touch" });
};

describe("Workouts tabs and lists", () => {
  it("Upcoming groups cards under date headers with minutes, count and equipment", async () => {
    render(<WorkoutsScreen />);
    expect(await screen.findByText("Upper Body")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Friday, December 25/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sunday, December 27" })).toBeInTheDocument();
    expect(screen.getByText("45 mins · 6 exercises")).toBeInTheDocument();
    expect(screen.getByText("~30 mins · 6 exercises")).toBeInTheDocument();
    expect(within(screen.getAllByRole("list", { name: "Equipment" })[0]).getByText("Dumbbells")).toBeInTheDocument();
    expect(screen.getByText(/no workout picked/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "All workouts" })).toBeInTheDocument();
    expect(screen.getByText("Mobility")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Upper Body/ })[0]).toHaveAttribute("href", "/workouts/w1");
  });

  it("shows skeletons first, then the list; header has New workout and the library", async () => {
    render(<WorkoutsScreen />);
    expect(screen.getByLabelText("Loading")).toBeInTheDocument();
    await screen.findByText("Upper Body");
    expect(screen.queryByLabelText("Loading")).toBeNull();
    expect(screen.getByRole("link", { name: /New workout/ })).toHaveAttribute("href", "/templates/new");
    expect(screen.getByRole("link", { name: "Exercise library" })).toHaveAttribute("href", "/library");
  });

  it("Extras and Backups explain the streak rule, list by kind and have empty states", async () => {
    render(<WorkoutsScreen />);
    fireEvent.click(screen.getByRole("tab", { name: "Extras" }));
    expect(screen.getByText("Optional sessions outside your plan. They count toward your streak.")).toBeInTheDocument();
    expect(await screen.findByText("Core Extra")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Backups" }));
    expect(screen.getByText("Quicker alternatives for busy days. They count toward your streak.")).toBeInTheDocument();
    expect(await screen.findByText("No backups yet")).toBeInTheDocument();
  });

  it("Completed shows finished sessions only: name, date, duration", async () => {
    render(<WorkoutsScreen />);
    fireEvent.click(screen.getByRole("tab", { name: "Completed" }));
    expect(await screen.findByText("Bench, Squat +1")).toBeInTheDocument();
    expect(screen.getByText(/Sunday, December 20 · 45:00 · 12 sets/)).toBeInTheDocument();
    expect(screen.queryByText("X")).toBeNull();
  });

  it("an error offers Try again, which reloads", async () => {
    failList = true;
    render(<WorkoutsScreen />);
    expect(await screen.findByText("Could not load workouts.")).toBeInTheDocument();
    failList = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Upper Body")).toBeInTheDocument();
  });

  it("opens the tab named in ?tab=", async () => {
    window.history.pushState({}, "", "/workouts?tab=extras");
    render(<WorkoutsScreen />);
    expect(await screen.findByText("Core Extra")).toBeInTheDocument();
    window.history.pushState({}, "", "/");
  });
});

describe("hint", () => {
  it("shows 'Press and hold to edit · Swipe left to delete' until dismissed, then never again", async () => {
    const first = render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    expect(screen.getByText("Press and hold to edit · Swipe left to delete")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss hint" }));
    expect(screen.queryByText(/Press and hold/)).toBeNull();
    expect(localStorage.getItem(HINT_KEY)).toBe("1");
    first.unmount();
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    expect(screen.queryByText(/Press and hold/)).toBeNull();
  });
});

describe("gestures on a card", () => {
  it("press and hold opens that workout in edit mode", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    fireEvent.pointerDown(surfaceOf("Upper Body"), { clientX: 50, clientY: 50, pointerId: 1, pointerType: "touch", button: 0 });
    act(() => { vi.advanceTimersByTime(520); });
    expect(push).toHaveBeenCalledWith("/templates/w1");
  });

  it("swipe left shows Delete; it asks first and deletes nothing until confirmed", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    swipeLeft(surfaceOf("Upper Body"));
    fireEvent.click(screen.getByRole("button", { name: "Delete Upper Body" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete this workout?" });
    expect(dialog).toHaveTextContent("Upper Body will be removed. Past sessions keep their history.");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("confirming deletes, reloads and says which day became a rest day", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    swipeLeft(surfaceOf("Upper Body"));
    fireEvent.click(screen.getByRole("button", { name: "Delete Upper Body" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Removed from Sun. That day is now a rest day.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["/api/templates/w1"]);
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith("/api/workouts/upcoming")).length).toBe(2));
  });

  it("a failed delete shows the error and keeps the list", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "DELETE" ? Response.json({ error: "update_required" }, { status: 409 }) : respond("/api/workouts/upcoming", "GET"))));
    swipeLeft(surfaceOf("Upper Body"));
    fireEvent.click(screen.getByRole("button", { name: "Delete Upper Body" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("TrainMe needs a quick update. Open Settings, then App updates.");
    expect(screen.getByRole("alert")).not.toHaveTextContent("update_required");
    expect(screen.getAllByText("Upper Body")[0]).toBeInTheDocument();
  });

  it("only one row stays open", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    swipeLeft(surfaceOf("Upper Body"));
    swipeLeft(surfaceOf("Lower Body"));
    expect(screen.getByLabelText("Delete Upper Body")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByLabelText("Delete Lower Body")).toHaveAttribute("aria-hidden", "false");
  });
});

describe("the ⋯ menu (accessible fallback)", () => {
  it("offers Edit, Duplicate and Delete", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    fireEvent.click(screen.getByRole("button", { name: "More actions for Upper Body" }));
    const sheet = await screen.findByRole("dialog", { name: "Upper Body" });
    const names = within(sheet).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Edit", "Duplicate", "Delete", "Cancel"]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Edit" }));
    expect(push).toHaveBeenCalledWith("/templates/w1");
  });

  it("Delete from the menu uses the same confirm dialog", async () => {
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    fireEvent.click(screen.getByRole("button", { name: "More actions for Upper Body" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alertdialog", { name: "Delete this workout?" })).toBeInTheDocument();
  });

  it("Duplicate copies through the templates API and says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (url === "/api/templates/w1") return Response.json({ id: "w1", name: "Upper Body", kind: "main", durationMins: null, notes: null, sections: [{ name: "Main", repeats: 1, items: [{ exerciseId: "x", trackingType: "weighted_reps", sets: [{ reps: 5 }] }] }] });
      if (url === "/api/templates" && method === "POST") return Response.json({ id: "w9" }, { status: 201 });
      return respond(url, method);
    }));
    render(<WorkoutsScreen />);
    await screen.findByText("Upper Body");
    fireEvent.click(screen.getByRole("button", { name: "More actions for Upper Body" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Duplicate" }));
    expect(await screen.findByText("Copied as “Upper Body copy”.")).toBeInTheDocument();
    expect(calls).toContainEqual({ url: "/api/templates", method: "POST" });
  });
});
