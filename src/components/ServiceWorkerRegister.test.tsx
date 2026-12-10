import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("ServiceWorkerRegister", () => {
  it("registers /sw.js in production and tolerates a rejection", () => {
    const register = vi.fn(async () => { throw new Error("x"); });
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    vi.stubEnv("NODE_ENV", "production");
    render(<ServiceWorkerRegister />);
    expect(register).toHaveBeenCalledWith("/sw.js");
  });
  it("after registering, asks the worker to warm the offline shell when online", async () => {
    const postMessage = vi.fn();
    const register = vi.fn(async () => ({}));
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: { register, ready: Promise.resolve({ active: { postMessage } }) } });
    vi.stubEnv("NODE_ENV", "production");
    const fetchMock = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ServiceWorkerRegister />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: "warm" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/templates"); // the workouts list for an offline Start
  });
  it("does not warm when offline or when registration fails", async () => {
    const postMessage = vi.fn();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("navigator", { onLine: false, serviceWorker: { register: vi.fn(async () => ({})), ready: Promise.resolve({ active: { postMessage } }) } });
    render(<ServiceWorkerRegister />);
    await new Promise((r) => setTimeout(r, 10));
    cleanup();
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: { register: vi.fn(async () => { throw new Error("x"); }), ready: Promise.resolve({ active: { postMessage } }) } });
    render(<ServiceWorkerRegister />);
    await new Promise((r) => setTimeout(r, 10));
    expect(postMessage).not.toHaveBeenCalled();
  });
  it("does nothing outside production or without serviceWorker support", () => {
    const register = vi.fn(async () => ({}));
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    render(<ServiceWorkerRegister />); // NODE_ENV=test
    expect(register).not.toHaveBeenCalled();
    cleanup();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("navigator", {});
    expect(() => render(<ServiceWorkerRegister />)).not.toThrow();
  });
});
