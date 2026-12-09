import { describe, expect, it } from "vitest";
import { imageUrls } from "./exerciseMedia";

describe("imageUrls", () => {
  it("builds pinned jsDelivr URLs", () => {
    expect(imageUrls(["Bench/0.jpg", "Bench/1.jpg"], "abc")).toEqual([
      "https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@abc/exercises/Bench/0.jpg",
      "https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@abc/exercises/Bench/1.jpg",
    ]);
  });
  it("returns [] for no paths", () => expect(imageUrls([], "abc")).toEqual([]));
});
