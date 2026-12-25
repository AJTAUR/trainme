import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isUpdateRequired, resetUpdateRequired, UPDATE_MESSAGE } from "@/lib/api/errors";

/**
 * I5: a database that has not been updated answers 409 {error:"update_required"}. Every screen says
 * what to do in plain words, never "update_required" or "Request failed (409)".
 */
const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/",
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock("@/components/SyncProvider", () => ({
  useSyncStatus: () => ({ pending: 0, dead: 0, refresh: () => {}, retry: async () => {}, exportDead: async () => {} }),
}));
vi.mock("@/hooks/useActiveWorkout", () => ({ useActiveWorkout: () => ({ workout: null, loaded: true, storageFailed: false, staleClosed: null, begin: () => {}, apply: () => null }) }));
vi.mock("@/components/WakeLockProvider", () => ({ useWakeLockControl: () => ({ held: false, warning: null, activate: () => {}, retry: () => {}, stop: () => {} }) }));

import HomeScreen from "@/components/home/HomeScreen";
import { PlayerScreen } from "@/components/player/PlayerScreen";
import { SettingsScreen } from "@/components/settings/SettingsScreen";
import { TemplateBuilder } from "@/components/templates/TemplateBuilder";
import WorkoutPreview from "@/components/workouts/WorkoutPreview";
import WorkoutsScreen from "@/components/workouts/WorkoutsScreen";

const needsUpdate = () => new Response(JSON.stringify({ error: "update_required" }), { status: 409, headers: { "content-type": "application/json" } });
const settings = { units: "lb", timezone: "UTC", restDefaultSec: 60, autoRest: false, goal: null };
const streak = { current: 4, longest: 7, total: 12, daysSinceLastMiss: null, bonus: 0 };
const template = { id: "t1", name: "Upper", kind: "main", durationMins: null, notes: null, estimatedMinutes: 15, equipment: [], items: [], sections: [] };
type Route = (url: string, method: string) => Response | undefined;

function stub(route: Route) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    return route(url, method) ?? (url.startsWith("/api/settings") ? Response.json(settings) : Response.json([]));
  }));
}
const noRawCodes = () => {
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/update_required/);
  expect(text).not.toMatch(/Request failed \(409\)/);
  expect(text).not.toMatch(/\b409\b/);
};

beforeEach(() => { push.mockReset(); replace.mockReset(); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); act(() => resetUpdateRequired()); });

describe("Today (HomeScreen)", () => {
  it("still shows the streak when only the schedule call fails, with the update words", async () => {
    stub((url) => {
      if (url.startsWith("/api/schedule")) return needsUpdate();
      if (url.startsWith("/api/streak")) return Response.json(streak);
      if (url.startsWith("/api/sessions")) return Response.json([]);
      if (url.startsWith("/api/templates")) return Response.json([]);
      return undefined;
    });
    render(<HomeScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent(UPDATE_MESSAGE);
    expect(screen.getByLabelText("Streak 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    noRawCodes();
    expect(isUpdateRequired()).toBe(true);
  });

  it("when everything fails with update_required the message is still plain", async () => {
    stub((url) => (url.startsWith("/api/settings") ? undefined : needsUpdate()));
    render(<HomeScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent(UPDATE_MESSAGE);
    noRawCodes();
  });

  it("a plain server error never shows the status either", async () => {
    stub((url) => (url.startsWith("/api/settings") ? undefined : new Response("<html>", { status: 502 })));
    render(<HomeScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Could not load/);
    expect(document.body.textContent).not.toMatch(/502/);
  });
});

describe("Template builder", () => {
  it("saving: update words, not the code", async () => {
    stub((url, method) => {
      if (method === "PUT" || method === "POST") return needsUpdate();
      if (url.startsWith("/api/templates/")) return Response.json({ ...template, sections: [{ name: "Warm-up", repeats: 1, items: [{ exerciseId: "p", name: "Plank", trackingType: "timed", sets: [{ durationSec: 30 }] }] }] });
      return undefined;
    });
    render(<TemplateBuilder id="t1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    expect(await screen.findByText(UPDATE_MESSAGE)).toBeInTheDocument();
    noRawCodes();
    expect(isUpdateRequired()).toBe(true);
  });
  it("loading: update words", async () => {
    stub((url) => (url.startsWith("/api/templates/") ? needsUpdate() : undefined));
    render(<TemplateBuilder id="t1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(UPDATE_MESSAGE);
    noRawCodes();
  });
});

describe("Settings", () => {
  it("saving the goal or the unit: update words", async () => {
    stub((url, method) => (url === "/api/settings" && method === "PUT" ? needsUpdate() : undefined));
    render(<SettingsScreen lockSha="abc" />);
    fireEvent.change(await screen.findByLabelText("Shown on Today"), { target: { value: "Run" } });
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
    expect(await screen.findByText(UPDATE_MESSAGE)).toBeInTheDocument();
    noRawCodes();
    expect(isUpdateRequired()).toBe(true);
  });
});

describe("Workouts", () => {
  it("the list: update words with Try again", async () => {
    stub((url) => (url.startsWith("/api/settings") ? undefined : needsUpdate()));
    render(<WorkoutsScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent(UPDATE_MESSAGE);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    noRawCodes();
  });
  it("the preview: update words", async () => {
    stub((url) => (url.startsWith("/api/templates/") ? needsUpdate() : undefined));
    render(<WorkoutPreview id="t1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(UPDATE_MESSAGE);
    noRawCodes();
  });
});

describe("Player", () => {
  it("the workout list on /play: update words", async () => {
    stub((url) => (url.startsWith("/api/templates") ? needsUpdate() : undefined));
    render(<PlayerScreen />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(UPDATE_MESSAGE));
    noRawCodes();
    expect(isUpdateRequired()).toBe(true);
  });
});
