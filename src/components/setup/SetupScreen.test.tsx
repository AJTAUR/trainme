import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SetupScreen } from "./SetupScreen";

const TOKEN = "FakePassw0rd123";
const HOST = "aws-0-us-east-1.pooler.supabase.com";
type Status = { migrated: boolean; exercises: number; hasOwner: boolean; ownerEmailHint: string | null; tokenConfigured: boolean; signInReady: boolean; target: { host: string } };

let state: Status;
let calls: { url: string; method: string; headers: Record<string, string>; body?: unknown }[];
let ownerAnswer: () => Response;

beforeEach(() => {
  state = { migrated: false, exercises: 0, hasOwner: false, ownerEmailHint: "owner@example.com", tokenConfigured: false, signInReady: true, target: { host: HOST } };
  calls = [];
  ownerAnswer = () => { state.hasOwner = true; return Response.json({ ok: true, email: "owner@example.com" }, { status: 201 }); };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, headers, body });
    if (headers["x-setup-token"] !== TOKEN) return Response.json({ error: "That isn't right. Use your Supabase database password." }, { status: 401 });
    if (url === "/api/setup/status") return Response.json(state);
    if (url === "/api/setup/migrate") { state.migrated = true; return Response.json({ ok: true, migrated: true }); }
    if (url === "/api/setup/exercises") { state.exercises = 873; return Response.json({ ok: true, imported: 873, exercises: 873 }); }
    if (url === "/api/setup/owner") return ownerAnswer();
    return new Response("nope", { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function enterToken(token = TOKEN) {
  fireEvent.change(screen.getByLabelText("Database password"), { target: { value: token } });
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
}

describe("SetupScreen", () => {
  it("asks for the database password and mentions the optional SETUP_TOKEN", () => {
    render(<SetupScreen />);
    expect(screen.getByLabelText("Database password")).toHaveAttribute("type", "password");
    expect(screen.getByText("The password you set for your Supabase database. (If you set a SETUP_TOKEN in Vercel, you can enter that instead.)")).toBeInTheDocument();
  });

  it("a password the browser cannot send in a header gets a plain explanation, not a network error", async () => {
    render(<SetupScreen />);
    await enterToken("FakePass\u20ac123");
    expect(await screen.findByRole("alert")).toHaveTextContent(/letters and numbers/i);
    expect(calls).toEqual([]);
  });

  it("a wrong password shows a plain error and reveals nothing", async () => {
    render(<SetupScreen />);
    await enterToken("wrong-token-wrong-token-wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't right/i);
    expect(screen.queryByText(HOST)).toBeNull();
    expect(screen.queryByRole("button", { name: /create tables/i })).toBeNull();
  });

  it("runs the steps in order, gated by status, then shows the success screen", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<SetupScreen />);
    await enterToken();

    expect(await screen.findByText(HOST)).toBeInTheDocument();
    const createTables = screen.getByRole("button", { name: /create tables/i });
    expect(createTables).toBeEnabled();
    expect(screen.getByRole("button", { name: /load exercises/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /create my login/i })).toBeDisabled();

    fireEvent.click(createTables);
    await waitFor(() => expect(screen.getByRole("button", { name: /load exercises/i })).toBeEnabled());
    expect(screen.getByRole("button", { name: /create my login/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /load exercises/i }));
    expect(await screen.findByText(/873 exercises loaded/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /create my login/i })).toBeEnabled());

    expect(screen.getByLabelText(/^email/i)).toHaveValue("owner@example.com");
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "correct horse battery" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "correct horse batterY" } });
    fireEvent.click(screen.getByRole("button", { name: /create my login/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/do not match/i);
    expect(calls.some((c) => c.url === "/api/setup/owner")).toBe(false);

    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "correct horse battery" } });
    fireEvent.click(screen.getByRole("button", { name: /create my login/i }));
    expect(await screen.findByText(/setup complete/i)).toBeInTheDocument();
    expect(screen.getByText("Setup is finished and this page is now closed.")).toBeInTheDocument();
    expect(screen.queryByText(/SETUP_TOKEN/)).toBeNull();
    expect(screen.getByRole("link", { name: /open the app/i })).toHaveAttribute("href", "/login");

    const owner = calls.find((c) => c.url === "/api/setup/owner")!;
    expect(owner.method).toBe("POST");
    expect(owner.body).toEqual({ email: "owner@example.com", password: "correct horse battery" });
    // The token travels only in the header, never in a URL, and is never stored.
    for (const c of calls) {
      expect(c.url).not.toContain(TOKEN);
      expect(c.headers["x-setup-token"]).toBe(TOKEN);
    }
    expect(setItem).not.toHaveBeenCalled();
  });

  it.each([[true], [false]])("reminds to remove SETUP_TOKEN only when one is set (%s)", async (tokenConfigured) => {
    const reminded = () => screen.queryByText(/remove the SETUP_TOKEN variable/i) !== null;
    state = { ...state, migrated: true, exercises: 873, tokenConfigured };
    render(<SetupScreen />);
    await enterToken();
    await waitFor(() => expect(screen.getByRole("button", { name: /create my login/i })).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "correct horse battery" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "correct horse battery" } });
    fireEvent.click(screen.getByRole("button", { name: /create my login/i }));
    await screen.findByText(/setup complete/i);
    expect(reminded()).toBe(tokenConfigured);

    cleanup();
    render(<SetupScreen />); // reopened later: "already complete"
    await enterToken();
    await screen.findByText(/setup is already complete/i);
    expect(reminded()).toBe(tokenConfigured);
  });

  it("checks the password length before sending", async () => {
    state = { ...state, migrated: true, exercises: 873 };
    render(<SetupScreen />);
    await enterToken();
    await waitFor(() => expect(screen.getByRole("button", { name: /create my login/i })).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: /create my login/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 10/i);
    expect(calls.some((c) => c.url === "/api/setup/owner")).toBe(false);
  });

  it.each([
    ["5 emoji", "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}", /at least 10/i],
    ["73 bytes", "ab".repeat(36) + "c", /at most 72 bytes/i],
  ])("%s are refused before sending", async (_n, pw, message) => {
    state = { ...state, migrated: true, exercises: 873 };
    render(<SetupScreen />);
    await enterToken();
    await waitFor(() => expect(screen.getByRole("button", { name: /create my login/i })).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: pw } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: pw } });
    fireEvent.click(screen.getByRole("button", { name: /create my login/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(calls.some((c) => c.url === "/api/setup/owner")).toBe(false);
  });

  it("resumes after a reload: completed steps show as done", async () => {
    state = { ...state, migrated: true, exercises: 873 };
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByText(/873 exercises loaded/i)).toBeInTheDocument();
    expect(screen.getByText(/tables created/i)).toBeInTheDocument();
  });

  it("says setup is already complete when a login exists, with no create form", async () => {
    state = { ...state, migrated: true, exercises: 873, hasOwner: true };
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByText(/setup is already complete/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /create my login/i })).toBeNull();
    expect(screen.queryByLabelText(/^password/i)).toBeNull();
  });

  it("an existing login with a pending database update: one button applies it", async () => {
    state = { ...state, migrated: false, exercises: 873, hasOwner: true };
    render(<SetupScreen />);
    await enterToken();
    fireEvent.click(await screen.findByRole("button", { name: "Update database" }));
    expect(await screen.findByText(/database is up to date/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update database" })).toBeNull();
    const call = calls.find((c) => c.url === "/api/setup/migrate")!;
    expect(call.method).toBe("POST");
    expect(call.headers["x-setup-token"]).toBe(TOKEN);
  });

  it("an existing login with the database up to date has no update button", async () => {
    state = { ...state, migrated: true, exercises: 873, hasOwner: true };
    render(<SetupScreen />);
    await enterToken();
    await screen.findByText(/setup is already complete/i);
    expect(screen.queryByRole("button", { name: "Update database" })).toBeNull();
  });

  it.each([[true], [false]])("says when sign-in is not configured (login exists: %s) and offers no login form action", async (hasOwner) => {
    state = { ...state, migrated: true, exercises: 873, hasOwner, signInReady: false };
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByText(/Sign-in is not configured/)).toBeInTheDocument();
    const create = screen.queryByRole("button", { name: /create my login/i });
    if (hasOwner) expect(create).toBeNull(); else expect(create).toBeDisabled();
  });

  it("explains when setup is turned off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ disabled: true })));
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByRole("alert")).toHaveTextContent(/not configured.*DATABASE_URL.*without the \[ \] brackets.*letters and numbers only/i);
  });

  it("shows the server's plain error when the database cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Could not reach the database. Check the Transaction pooler address." }, { status: 502 })));
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Transaction pooler/);
  });
});
