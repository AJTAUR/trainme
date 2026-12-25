import { describe, expect, it } from "vitest";
import { activeTab, chromeFor, isFrameRoute } from "./chrome";

describe("route -> chrome", () => {
  it.each(["/", "/workouts", "/workouts/", "/progress", "/library", "/settings"])("%s shows the tab bar", (p) => {
    expect(chromeFor(p).tabBar).toBe(true);
    expect(isFrameRoute(p)).toBe(false);
  });

  it.each([
    "/login", "/setup", "/play", "/play/abc", "/workout", "/workouts/abc", "/workouts/abc/edit",
    "/templates", "/templates/new", "/templates/6f1c",
  ])("%s is a full-screen frame route without the tab bar", (p) => {
    expect(chromeFor(p).tabBar).toBe(false);
    expect(isFrameRoute(p)).toBe(true);
  });

  it("does not confuse similarly named tab routes", () => {
    expect(isFrameRoute("/workouts")).toBe(false);
    expect(isFrameRoute("/workout")).toBe(true);
    expect(isFrameRoute("/library")).toBe(false);
  });

  it("handles a missing pathname (tab bar stays on)", () => {
    expect(chromeFor(null).tabBar).toBe(true);
  });

  it("marks the active tab", () => {
    expect(activeTab("/")).toBe("/");
    expect(activeTab("/workouts")).toBe("/workouts");
    expect(activeTab("/progress")).toBe("/progress");
    expect(activeTab("/library")).toBe("/library");
    expect(activeTab("/settings")).toBeNull();
  });
});
