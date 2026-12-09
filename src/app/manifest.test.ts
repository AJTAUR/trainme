import { describe, expect, it } from "vitest";
import manifest from "./manifest";

describe("manifest", () => {
  it("is a standalone app starting at /", () => {
    const m = manifest();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
  });

  it("includes a 512x512 icon", () => {
    const icons = manifest().icons ?? [];
    expect(icons.some((i) => i.sizes === "512x512")).toBe(true);
  });
});
