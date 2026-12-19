import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SetupScreen } from "./SetupScreen";

const TOKEN = "a-very-long-setup-token-123456";
const HOST = "aws-0-us-east-1.pooler.supabase.com";
type Status = { migrated: boolean; exercises: number; hasOwner: boolean; ownerEmailHint: string | null; target: { host: string } };

let state: Status;
let calls: { url: string; method: string; headers: Record<string, string>; body?: unknown }[];
let ownerAnswer: () => Response;

beforeEach(() => {
  state = { migrated: false, exercises: 0, hasOwner: false, ownerEmailHint: "owner@example.com", target: { host: HOST } };
  calls = [];
  ownerAnswer = () => { state.hasOwner = true; return Response.json({ ok: true, email: "owner@example.com" }, { status: 201 }); };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, headers, body });
    if (headers["x-setup-token"] !== TOKEN) return Response.json({ error: "That setup token is not right." }, { status: 401 });
    if (url === "/api/setup/status") return Response.json(state);
    if (url === "/api/setup/migrate") { state.migrated = true; return Response.json({ ok: true, migrated: true }); }
    if (url === "/api/setup/exercises") { state.exercises = 873; return Response.json({ ok: true, imported: 873, exercises: 873 }); }
    if (url === "/api/setup/owner") return ownerAnswer();
    return new Response("nope", { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function enterToken(token = TOKEN) {
  fireEvent.change(screen.getByLabelText(/setup token/i), { target: { value: token } });
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
}

describe("SetupScreen", () => {
  it("a wrong token shows a plain error and reveals nothing", async () => {
    render(<SetupScreen />);
    await enterToken("wrong-token-wrong-token-wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent(/not right/i);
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
    expect(screen.getByText(/Now delete the SETUP_TOKEN variable in Vercel and redeploy/)).toBeInTheDocument();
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

  it("explains when setup is turned off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ disabled: true })));
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByRole("alert")).toHaveTextContent(/turned off/i);
  });

  it("shows the server's plain error when the database cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Could not reach the database. Check the Transaction pooler address." }, { status: 502 })));
    render(<SetupScreen />);
    await enterToken();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Transaction pooler/);
  });
});
