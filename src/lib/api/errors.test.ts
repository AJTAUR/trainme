import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, UPDATE_MESSAGE, apiMessage, errorOf, isUpdateRequired, noteUpdateRequired, readApiError, resetUpdateRequired, subscribeUpdateRequired, updateRequiredSnapshot } from "./errors";

afterEach(() => resetUpdateRequired());
const res = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("plain words for failed calls", () => {
  it("says what to do for 409 update_required, never the code or the status", async () => {
    expect(UPDATE_MESSAGE).toBe("TrainMe needs a quick update. Open Settings, then App updates.");
    expect(await readApiError(res(409, { error: "update_required" }), "Could not load.")).toBe(UPDATE_MESSAGE);
    expect(apiMessage(409, { error: "update_required" }, "x")).not.toMatch(/409|update_required/);
  });
  it("keeps the server's own sentence for other errors, else the fallback", async () => {
    expect(await readApiError(res(400, { error: "Name is too long" }), "Could not save.")).toBe("Name is too long");
    expect(await readApiError(res(500, "<html>oops</html>"), "Could not save.")).toBe("Could not save.");
    expect(await readApiError(res(404, {}), "Could not load.")).toBe("Could not load.");
  });
  it("a 409 with another error is not an update", () => {
    expect(apiMessage(409, { error: "Name taken" }, "x")).toBe("Name taken");
  });
  it("turns thrown ApiErrors, plain Errors and junk into a sentence", () => {
    expect(errorOf(new ApiError(409, "update_required", UPDATE_MESSAGE), "f")).toBe(UPDATE_MESSAGE);
    expect(errorOf(new Error("Request failed (409)"), "Could not load.")).toBe("Could not load.");
    expect(errorOf(new Error("Name taken"), "f")).toBe("Name taken");
    expect(errorOf("zzz", "fallback")).toBe("fallback");
  });
});

describe("the update-needed flag shared by every screen", () => {
  it("is raised when a call needs the update, and tells subscribers", () => {
    expect(isUpdateRequired()).toBe(false);
    const seen = vi.fn();
    const off = subscribeUpdateRequired(seen);
    noteUpdateRequired();
    expect(isUpdateRequired()).toBe(true);
    expect(updateRequiredSnapshot()).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    noteUpdateRequired();
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });
  it("readApiError raises it as a side effect", async () => {
    await readApiError(res(409, { error: "update_required" }), "x");
    expect(isUpdateRequired()).toBe(true);
  });
  it("other errors do not", async () => {
    await readApiError(res(500, { error: "boom" }), "x");
    expect(isUpdateRequired()).toBe(false);
  });
});
