import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { useSettings } from "./useSettings";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("useSettings", () => {
  it("is null until loaded, fetches once, refresh refetches", async () => {
    const fetchMock = vi.fn(async () => Response.json({ units: "kg", timezone: "UTC", restDefaultSec: 90, autoRest: true }));
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(() => useSettings());
    expect(result.current.settings).toBeNull();
    await waitFor(() => expect(result.current.settings?.units).toBe("kg"));
    rerender();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await result.current.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stays null when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    const { result } = renderHook(() => useSettings());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.settings).toBeNull();
  });
});
