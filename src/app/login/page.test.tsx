import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LoginPage from "./page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("login page messages", () => {
  it.each([
    [401, "Invalid email or password"],
    [429, "Too many attempts, try again later"],
    [500, "TrainMe has a configuration or server problem. Open /setup."],
    [503, "TrainMe has a configuration or server problem. Open /setup."],
  ])("%i", async (status, message) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status })));
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "whatever password" } });
    fireEvent.submit(screen.getByRole("button", { name: /sign in/i }).closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });
});
