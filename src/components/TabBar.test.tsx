import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import TabBar from "./TabBar";

afterEach(cleanup);

describe("TabBar", () => {
  it("is shown on app pages with the current tab marked", () => {
    pathname = "/history";
    render(<TabBar />);
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page");
  });

  it("is hidden on the login page", () => {
    pathname = "/login";
    render(<TabBar />);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("is hidden on the one-time setup page", () => {
    pathname = "/setup";
    render(<TabBar />);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
