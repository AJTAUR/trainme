import { beforeEach, describe, expect, it } from "vitest";
import { isFavorite, loadFavorites, toggleFavorite } from "./favorites";

beforeEach(() => localStorage.clear());

describe("favorite exercises (kept on this phone)", () => {
  it("starts empty, toggles on and off, and remembers", () => {
    expect(loadFavorites()).toEqual([]);
    expect(toggleFavorite("bench")).toBe(true);
    expect(isFavorite("bench")).toBe(true);
    expect(loadFavorites()).toEqual(["bench"]);
    expect(toggleFavorite("bench")).toBe(false);
    expect(isFavorite("bench")).toBe(false);
  });
  it("ignores junk in storage", () => {
    localStorage.setItem("trainme.favorites", JSON.stringify(["a", 3, null, "b"]));
    expect(loadFavorites()).toEqual(["a", "b"]);
    localStorage.setItem("trainme.favorites", "{oops");
    expect(loadFavorites()).toEqual([]);
  });
});
