import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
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
