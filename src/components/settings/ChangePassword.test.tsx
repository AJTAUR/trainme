import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChangePassword } from "./ChangePassword";

const OLD = "fake-old-password-1";
const NEW = "fake-new-password-2";
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const current = () => screen.getByLabelText("Current password") as HTMLInputElement;
const next = () => screen.getByLabelText("New password (at least 10 characters)") as HTMLInputElement;
const confirm = () => screen.getByLabelText("Repeat new password") as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Change password" });

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function submit(a = OLD, b = NEW, c = b) {
  fireEvent.change(current(), { target: { value: a } });
  fireEvent.change(next(), { target: { value: b } });
  fireEvent.change(confirm(), { target: { value: c } });
  fireEvent.click(save());
}

describe("ChangePassword", () => {
  it.each([
    ["a mismatch", NEW, `${NEW}x`, /do not match/],
    ["a short password", "short-9ch", "short-9ch", /at least 10 characters/],
    ["5 emoji (too few characters)", "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}", "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}", /at least 10 characters/],
    ["73 bytes", "ab".repeat(36) + "c", "ab".repeat(36) + "c", /at most 72 bytes/],
  ])("%s is caught before any request", async (_n, b, c, message) => {
    render(<ChangePassword />);
    submit(OLD, b, c);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends once, says so, clears the fields and stores nothing", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    let answer = (_r: Response) => { void _r; };
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    render(<ChangePassword />);
    submit();
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    answer(Response.json({ ok: true }));
    expect(await screen.findByRole("status")).toHaveTextContent("Password changed.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/account/password");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ currentPassword: OLD, newPassword: NEW });
    expect([current().value, next().value, confirm().value]).toEqual(["", "", ""]);
    expect(save()).toBeEnabled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it.each([
    [401, "Your current password is wrong."],
    [429, "Too many wrong attempts. Wait 15 minutes, then try again."],
    [400, "Choose a different password from your current one."],
  ])("shows the server's message for %i and keeps the fields", async (status, error) => {
    fetchMock.mockImplementation(async () => Response.json({ error }, { status }));
    render(<ChangePassword />);
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    expect(current().value).toBe(OLD);
    expect(screen.queryByText("Password changed.")).toBeNull();
  });

  it("explains an expired session, a broken answer and no connection in plain words", async () => {
    render(<ChangePassword />);
    fetchMock.mockImplementation(async () => Response.json({ error: "Unauthorized" }, { status: 401 }));
    submit();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/signed out/));
    fetchMock.mockImplementation(async () => new Response("<html>", { status: 502 }));
    submit();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Could not change the password/));
    fetchMock.mockImplementation(async () => { throw new TypeError("offline"); });
    submit();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/connection/));
  });

  it("show/hide switches all three fields; autocomplete hints are set", () => {
    render(<ChangePassword />);
    const types = () => [current(), next(), confirm()].map((i) => i.type);
    expect(types()).toEqual(["password", "password", "password"]);
    fireEvent.click(screen.getByRole("button", { name: "Show passwords" }));
    expect(types()).toEqual(["text", "text", "text"]);
    fireEvent.click(screen.getByRole("button", { name: "Hide passwords" }));
    expect(types()).toEqual(["password", "password", "password"]);
    expect([current(), next(), confirm()].map((i) => i.autocomplete)).toEqual(["current-password", "new-password", "new-password"]);
  });

  it("has a hidden read-only username field with the owner's email before the password fields (Keychain)", () => {
    const { container } = render(<ChangePassword ownerEmail="owner@example.com" />);
    const hidden = container.querySelector('input[type="email"]') as HTMLInputElement;
    expect(hidden.value).toBe("owner@example.com");
    expect(hidden.readOnly).toBe(true);
    expect(hidden.autocomplete).toBe("username");
    expect(hidden.tabIndex).toBe(-1);
    expect(hidden).toHaveAttribute("aria-hidden", "true");
    expect(hidden.className).toMatch(/sr-only/);
    expect(hidden.compareDocumentPosition(current()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByLabelText(/owner@example.com/)).toBeNull();
  });

  it("renders no username field when the email is unknown", () => {
    const { container } = render(<ChangePassword />);
    expect(container.querySelector('input[type="email"]')).toBeNull();
  });

  it("says that other devices stay signed in", () => {
    render(<ChangePassword />);
    expect(screen.getByText(/Other devices stay signed in until their login expires \(up to 30 days\)/)).toBeInTheDocument();
  });
});
