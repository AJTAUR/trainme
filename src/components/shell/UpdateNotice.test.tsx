import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteUpdateRequired, resetUpdateRequired } from "@/lib/api/errors";

vi.mock("next/navigation", () => ({ usePathname: () => mockPath.value }));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock("@/components/settings/DatabaseUpdate", () => ({ DatabaseUpdateBanner: () => null }));
vi.mock("./TabBar", () => ({ default: () => <nav aria-label="Tabs" /> }));
const mockPath = { value: "/play" };

import AppShell from "./AppShell";

afterEach(() => { cleanup(); act(() => resetUpdateRequired()); });

describe("update notice on the full-screen routes", () => {
  it("appears when any call needs the update, in plain words, with a way to Settings", () => {
    mockPath.value = "/play";
    render(<AppShell><p>Player</p></AppShell>);
    expect(screen.queryByText(/quick update/)).toBeNull();
    act(() => noteUpdateRequired());
    expect(screen.getByRole("status", { name: "App update" })).toHaveTextContent("TrainMe needs a quick update. Open Settings, then App updates.");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.getByRole("status", { name: "App update" }).textContent).not.toMatch(/update_required|409/);
  });
  it("can be dismissed, and is not on the sign-in screens or the tab screens", () => {
    mockPath.value = "/workouts/abc";
    const { unmount } = render(<AppShell><p>Preview</p></AppShell>);
    act(() => noteUpdateRequired());
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("status", { name: "App update" })).toBeNull();
    unmount();
    mockPath.value = "/login";
    render(<AppShell><p>Login</p></AppShell>);
    expect(screen.queryByRole("status", { name: "App update" })).toBeNull();
    cleanup();
    mockPath.value = "/";
    render(<AppShell><p>Today</p></AppShell>);
    expect(screen.queryByRole("status", { name: "App update" })).toBeNull();
  });
});
