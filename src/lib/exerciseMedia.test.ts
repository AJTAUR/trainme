import { describe, expect, it } from "vitest";
import { imageUrls } from "./exerciseMedia";

describe("imageUrls", () => {
  it("builds pinned raw.githubusercontent URLs", () => {
    expect(imageUrls(["Bench/0.jpg", "Bench/1.jpg"], "abc")).toEqual([
      "https://raw.githubusercontent.com/yuhonas/free-exercise-db/abc/exercises/Bench/0.jpg",
      "https://raw.githubusercontent.com/yuhonas/free-exercise-db/abc/exercises/Bench/1.jpg",
    ]);
  });
  it("returns [] for no paths", () => expect(imageUrls([], "abc")).toEqual([]));
});
