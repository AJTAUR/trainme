import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ExerciseMedia } from "./ExerciseMedia";

const base = { name: "Bench Press", primaryMuscles: ["chest"], imageUrls: [] as string[], mediaUrl: null as string | null };

describe("ExerciseMedia", () => {
  it("renders a video for an mp4 mediaUrl", () => {
    const { container } = render(<ExerciseMedia exercise={{ ...base, mediaUrl: "https://x.test/a.mp4" }} />);
    const v = container.querySelector("video")!;
    expect(v).toBeTruthy();
    expect(v.getAttribute("src")).toBe("https://x.test/a.mp4");
    expect(v.loop).toBe(true);
    expect(v.muted).toBe(true);
    expect(v.autoplay).toBe(true);
    expect(v.getAttribute("playsinline")).not.toBeNull();
  });

  it("renders an img for a gif mediaUrl", () => {
    render(<ExerciseMedia exercise={{ ...base, mediaUrl: "https://x.test/a.gif" }} />);
    expect(screen.getByAltText("Bench Press").getAttribute("src")).toBe("https://x.test/a.gif");
  });

  it("renders two crossfading images, first is base-visible", () => {
    render(<ExerciseMedia exercise={{ ...base, imageUrls: ["/1.jpg", "/2.jpg"] }} />);
    const imgs = screen.getAllByAltText("Bench Press");
    expect(imgs).toHaveLength(2);
    imgs.forEach((i) => expect(i.className).toContain("exercise-crossfade"));
    expect(imgs[0].className).toContain("opacity-100");
    expect(imgs[1].className).toContain("opacity-0");
  });

  it("renders one static image without crossfade", () => {
    render(<ExerciseMedia exercise={{ ...base, imageUrls: ["/1.jpg"] }} />);
    const imgs = screen.getAllByAltText("Bench Press");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].className).not.toContain("exercise-crossfade");
  });

  it("renders a placeholder with name and muscle when no media", () => {
    const { container } = render(<ExerciseMedia exercise={base} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Bench Press")).toBeTruthy();
    expect(screen.getByText("chest")).toBeTruthy();
  });

  it("falls back to placeholder when an image errors", () => {
    const { container } = render(<ExerciseMedia exercise={{ ...base, imageUrls: ["/1.jpg"] }} />);
    fireEvent.error(screen.getByAltText("Bench Press"));
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("chest")).toBeTruthy();
  });

  it("falls through to images when mediaUrl errors", () => {
    render(<ExerciseMedia exercise={{ ...base, mediaUrl: "/a.gif", imageUrls: ["/1.jpg"] }} />);
    fireEvent.error(screen.getByAltText("Bench Press"));
    expect(screen.getByAltText("Bench Press").getAttribute("src")).toBe("/1.jpg");
  });

  it("falls through when a video errors", () => {
    const { container } = render(<ExerciseMedia exercise={{ ...base, mediaUrl: "/a.mp4", imageUrls: ["/1.jpg"] }} />);
    fireEvent.error(container.querySelector("video")!);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByAltText("Bench Press").getAttribute("src")).toBe("/1.jpg");
  });

  it("lazy loads unless eager", () => {
    const { rerender } = render(<ExerciseMedia exercise={{ ...base, imageUrls: ["/1.jpg"] }} />);
    expect(screen.getByAltText("Bench Press").getAttribute("loading")).toBe("lazy");
    rerender(<ExerciseMedia eager exercise={{ ...base, imageUrls: ["/1.jpg"] }} />);
    expect(screen.getByAltText("Bench Press").getAttribute("loading")).toBe("eager");
  });

  it("defines crossfade keyframes with reduced-motion handling in css", async () => {
    const fs = await import("node:fs");
    const css = fs.readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(".exercise-crossfade");
    expect(css).toContain("prefers-reduced-motion");
  });
});
