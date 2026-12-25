// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { RequestError, readJson, route } from "./http";

const post = (body: BodyInit) => new Request("http://x", { method: "POST", body, duplex: "half" } as RequestInit);

describe("readJson", () => {
  it("parses JSON within the limit", async () => {
    expect(await readJson(post('{"a":"é"}'), 100)).toEqual({ a: "é" });
  });
  it("stops reading a body over the limit, counted in bytes, whatever the headers say", async () => {
    await expect(readJson(post(JSON.stringify("é".repeat(60))), 100)).rejects.toMatchObject({ status: 413 });
    const pull = vi.fn((c: ReadableStreamDefaultController) => c.enqueue(new Uint8Array(60)));
    await expect(readJson(post(new ReadableStream({ pull })), 100)).rejects.toMatchObject({ status: 413 });
    expect(pull.mock.calls.length).toBeLessThan(6);
  });
  it("invalid or empty JSON is a 400", async () => {
    await expect(readJson(post("{nope"), 100)).rejects.toMatchObject({ status: 400, message: "Invalid JSON" });
    await expect(readJson(new Request("http://x", { method: "POST" }), 100)).rejects.toMatchObject({ status: 400 });
  });
});

describe("route", () => {
  const failing = (e: unknown) => route(async () => { throw e; })();
  it("answers a missing column or table, also as the cause of a driver error, with 409 update_required", async () => {
    for (const code of ["42703", "42P01"]) {
      const res = await failing(new Error("Failed query", { cause: Object.assign(new Error("x"), { code }) }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "update_required" });
    }
  });
  it("answers a RequestError with its status and message, and lets anything else through", async () => {
    const res = await failing(new RequestError("Nope", 404));
    expect([res.status, await res.json()]).toEqual([404, { error: "Nope" }]);
    await expect(failing(new Error("bug"))).rejects.toThrow("bug");
  });
});
