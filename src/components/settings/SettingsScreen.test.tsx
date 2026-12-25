import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));
const retry = vi.fn(async () => {});
const exportDead = vi.fn(async () => {});
vi.mock("@/components/SyncProvider", () => ({
  useSyncStatus: () => ({ pending: 2, dead: 1, refresh: () => {}, retry, exportDead }),
}));

import { SettingsScreen } from "./SettingsScreen";

const initial = { units: "lb", timezone: "America/Chicago", restDefaultSec: 60, autoRest: false };
let calls: { url: string; method: string; body?: unknown }[];

beforeEach(() => {
  calls = [];
  retry.mockClear(); exportDead.mockClear(); replace.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url.startsWith("/api/settings") && method === "GET") return Response.json({ ...initial, ownerEmail: "owner@example.com" });
    if (url === "/api/settings" && method === "PUT") return Response.json({ settings: { ...initial, ...body }, convertedTemplates: 3 });
    return Response.json({ ok: true });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const puts = () => calls.filter((c) => c.method === "PUT");
const WARNING = /Saved workout weights will be converted and rounded \(for example 20 lb becomes 10 kg\)\. Switching back may not return the original numbers\. Past workouts keep the unit they were logged in\./;

describe("SettingsScreen", () => {
  it("saves the goal from the Your goal field and can clear it", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    const field = await screen.findByLabelText("Shown on Today");
    const save = screen.getByRole("button", { name: "Save goal" });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: "  Run a 10k  " } });
    fireEvent.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body).toEqual({ goal: "Run a 10k" });
    expect(await screen.findByText("Goal saved.")).toBeTruthy();
  });

  it("an emptied goal is sent as null", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      if (method === "GET") return Response.json({ ...initial, goal: "Old goal" });
      return Response.json({ settings: { ...initial, ...body }, convertedTemplates: 0 });
    }));
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.change(await screen.findByLabelText("Shown on Today"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body).toEqual({ goal: null });
  });

  it("hands the owner's email to the change-password form as a hidden username field", async () => {
    const { container } = render(<SettingsScreen lockSha="abc123" />);
    await screen.findByRole("radio", { name: "kg" });
    expect((container.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("owner@example.com");
  });

  it("shows the unit warning and does not PUT until confirmed", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("radio", { name: "kg" }));
    expect(screen.getByText(WARNING)).toBeTruthy();
    expect(puts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /convert and switch/i }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body).toEqual({ units: "kg" });
    expect(await screen.findByText(/3 workouts converted/i)).toBeTruthy();
  });

  it("cancel closes the warning without PUT", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("radio", { name: "kg" }));
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByText(WARNING)).toBeNull();
    expect(puts()).toHaveLength(0);
  });

  it("warns when the timezone is changed and saves only on Save", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    const tz = await screen.findByLabelText("Time zone");
    fireEvent.change(tz, { target: { value: "Europe/Paris" } });
    expect(screen.getByText("Changing your timezone changes what counts as 'today'. Past workouts keep the timezone they were logged in.")).toBeTruthy();
    expect(puts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Save time zone" }));
    await waitFor(() => expect(puts()[0]?.body).toEqual({ timezone: "Europe/Paris" }));
  });

  it("rest settings: toggle auto rest and step the default", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("switch", { name: /auto rest/i }));
    await waitFor(() => expect(puts()[0]?.body).toEqual({ autoRest: true }));
    fireEvent.click(screen.getByRole("button", { name: /increase rest/i }));
    await waitFor(() => expect(puts()[1]?.body).toEqual({ restDefaultSec: 70 }));
  });

  it("sync status shows counts and wires Retry sync and Export unsynced data", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    expect(await screen.findByText(/2 waiting to sync/)).toBeTruthy();
    expect(screen.getByText(/1 need attention/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
    fireEvent.click(screen.getByRole("button", { name: "Export unsynced data" }));
    expect(retry).toHaveBeenCalled();
    expect(exportDead).toHaveBeenCalled();
  });

  it("links, export, credits and sha", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    expect((await screen.findByRole("link", { name: "Manage workouts" })).getAttribute("href")).toBe("/templates");
    expect(screen.getByRole("link", { name: "Weekly schedule" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Export my data" }).getAttribute("href")).toBe("/api/export");
    expect(screen.getByText(/free-exercise-db \(public domain, Unlicense\), pinned to the commit in exercise-db\.lock\.json/)).toBeTruthy();
    expect(screen.getByText("abc123")).toBeTruthy();
  });

  it("has the change password form in the Account card", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    const account = (await screen.findByRole("heading", { name: "Account" })).closest("section")!;
    expect(account.contains(screen.getByRole("button", { name: "Change password" }))).toBe(true);
    expect(account.contains(screen.getByRole("button", { name: "Log out" }))).toBe(true);
  });

  it("log out calls POST /api/logout then goes to /login", async () => {
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(calls.some((c) => c.url === "/api/logout" && c.method === "POST")).toBe(true);
  });

  it("log out also drops the offline copies (worker pages, saved workouts list) before going to /login", async () => {
    localStorage.setItem("trainme.templates", "[]");
    localStorage.setItem("trainme.exerciseLookup", "{}");
    const order: string[] = [];
    const postMessage = vi.fn(() => { order.push("clear"); });
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: { controller: { postMessage } } });
    replace.mockImplementation(() => { order.push("login"); });
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(postMessage).toHaveBeenCalledWith({ type: "clear" });
    expect(order).toEqual(["clear", "login"]);
    expect(localStorage.getItem("trainme.templates")).toBeNull();
    expect(localStorage.getItem("trainme.exerciseLookup")).toBeNull();
    replace.mockReset();
  });

  it("log out still goes to /login when clearing and the logout call both fail", async () => {
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: { controller: { postMessage: () => { throw new Error("gone"); } } } });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/logout") throw new TypeError("offline");
      return Response.json(initial);
    }));
    render(<SettingsScreen lockSha="abc123" />);
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });
});
