import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EnableNotifications } from "./EnableNotifications";

const KEY = "BDkV8UaLqKkEXAMPLEKEYEXAMPLEKEYEXAMPLEKEYEXAMPLEKEYEXAMPLEKEYEXAMPLEKEYEXAMPLEKEYEXAMPLE";
const SUB_JSON = { endpoint: "https://push.example.com/abc", keys: { p256dh: "p", auth: "a" } };

let subscribe: ReturnType<typeof vi.fn>;
let getSubscription: ReturnType<typeof vi.fn>;
let existing: { toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn>; endpoint: string } | null;
let fetchMock: ReturnType<typeof vi.fn>;
let perm: NotificationPermission;
let requestPermission: ReturnType<typeof vi.fn>;

function env({ ios = false, standalone = true, support = true } = {}) {
  const reg = { pushManager: { subscribe, getSubscription } };
  vi.stubGlobal("navigator", {
    userAgent: ios ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" : "Mozilla/5.0 (Linux; Android 14)",
    maxTouchPoints: 5,
    onLine: true,
    standalone: ios ? standalone : undefined,
    serviceWorker: support ? { getRegistration: async () => reg, register: async () => reg } : undefined,
  });
  window.matchMedia = ((q: string) => ({ matches: !ios && standalone && q.includes("standalone"), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  if (support) {
    vi.stubGlobal("Notification", Object.assign(function () {}, { get permission() { return perm; }, requestPermission }));
    vi.stubGlobal("PushManager", function () {});
    (window as unknown as Record<string, unknown>).Notification = (globalThis as unknown as Record<string, unknown>).Notification;
    (window as unknown as Record<string, unknown>).PushManager = (globalThis as unknown as Record<string, unknown>).PushManager;
  } else {
    delete (window as unknown as Record<string, unknown>).Notification;
    delete (window as unknown as Record<string, unknown>).PushManager;
  }
}

beforeEach(() => {
  perm = "default";
  existing = null;
  requestPermission = vi.fn(async () => { perm = "granted"; return perm; });
  subscribe = vi.fn(async () => ({ toJSON: () => SUB_JSON, unsubscribe: vi.fn(async () => true), endpoint: SUB_JSON.endpoint }));
  getSubscription = vi.fn(async () => existing);
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("EnableNotifications", () => {
  it("permission denied shows the explanation and never subscribes", async () => {
    requestPermission.mockImplementation(async () => { perm = "denied"; return perm; });
    env();
    render(<EnableNotifications vapidPublicKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on alerts" }));
    expect(await screen.findByText(/Settings -> Notifications -> TrainMe/)).toBeInTheDocument();
    expect(screen.getByText(/in-app sound/)).toBeInTheDocument();
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("iOS outside the Home Screen app asks to add it first and does not prompt", async () => {
    env({ ios: true, standalone: false, support: false });
    render(<EnableNotifications vapidPublicKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on alerts" }));
    expect(await screen.findByText(/Add TrainMe to your Home Screen first \(Share -> Add to Home Screen\), then turn on alerts/)).toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("granted flow subscribes with the VAPID key and POSTs the subscription", async () => {
    env({ ios: true, standalone: true });
    render(<EnableNotifications vapidPublicKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on alerts" }));
    await screen.findByText("Alerts on");
    expect(requestPermission).toHaveBeenCalledTimes(1);
    const opts = subscribe.mock.calls[0][0];
    expect(opts.userVisibleOnly).toBe(true);
    expect(opts.applicationServerKey).toBeInstanceOf(Uint8Array);
    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/push/subscribe")!;
    expect(call[1].method).toBe("POST");
    expect(JSON.parse(call[1].body)).toEqual(SUB_JSON);
  });

  it("shows 'Alerts on' for an existing subscription; Turn off unsubscribes and DELETEs", async () => {
    perm = "granted";
    existing = { toJSON: () => SUB_JSON, unsubscribe: vi.fn(async () => true), endpoint: SUB_JSON.endpoint };
    env();
    render(<EnableNotifications vapidPublicKey={KEY} />);
    await screen.findByText("Alerts on");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await screen.findByText("Alerts off");
    expect(existing.unsubscribe).toHaveBeenCalled();
    const call = fetchMock.mock.calls.find((c) => c[1]?.method === "DELETE")!;
    expect(call[0]).toBe("/api/push/subscribe");
    expect(JSON.parse(call[1].body)).toEqual({ endpoint: SUB_JSON.endpoint });
  });

  it("Send test alert POSTs /api/push/test and reports the result", async () => {
    perm = "granted";
    existing = { toJSON: () => SUB_JSON, unsubscribe: vi.fn(), endpoint: SUB_JSON.endpoint };
    env();
    render(<EnableNotifications vapidPublicKey={KEY} />);
    await screen.findByText("Alerts on");
    fireEvent.click(screen.getByRole("button", { name: "Send test alert" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/push/test", expect.objectContaining({ method: "POST" })));
    expect(await screen.findByText(/Test alert sent/)).toBeInTheDocument();
  });

  it("a failed server subscribe rolls back and shows an error", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    env();
    render(<EnableNotifications vapidPublicKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on alerts" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Could not turn on alerts/);
    expect(screen.getByText("Alerts off")).toBeInTheDocument();
  });

  it("explains when the browser lacks push support", async () => {
    env({ support: false });
    render(<EnableNotifications vapidPublicKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on alerts" }));
    expect(await screen.findByText(/doesn't support alerts/)).toBeInTheDocument();
  });
});
