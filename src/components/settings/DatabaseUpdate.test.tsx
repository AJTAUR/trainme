import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DatabaseUpdateBanner, DatabaseUpdateRow } from "./DatabaseUpdate";

let upToDate: boolean;
let postStatus: number;
let posts: number;
beforeEach(() => {
  upToDate = false; postStatus = 200; posts = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe("/api/account/migrate");
    if (init?.method === "POST") {
      posts++;
      if (postStatus !== 200) return Response.json({ error: "Could not update." }, { status: postStatus });
      upToDate = true;
      return Response.json({ upToDate: true, applied: ["x"] });
    }
    return Response.json({ upToDate, pending: upToDate ? [] : ["x"] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("DatabaseUpdateRow", () => {
  it("shows an available update, applies it, then says up to date", async () => {
    render(<DatabaseUpdateRow />);
    expect(await screen.findByText("Update available")).toBeInTheDocument();
    expect(posts).toBe(0); // never updates by itself
    fireEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(await screen.findByText("Database up to date")).toBeInTheDocument();
    expect(posts).toBe(1);
    expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
  });

  it("checks again on tap", async () => {
    upToDate = true;
    render(<DatabaseUpdateRow />);
    await screen.findByText("Database up to date");
    upToDate = false;
    fireEvent.click(screen.getByRole("button", { name: /Check for app updates/ }));
    expect(await screen.findByText("Update available")).toBeInTheDocument();
  });

  it("a failed update shows the reason and can be retried", async () => {
    postStatus = 502;
    render(<DatabaseUpdateRow />);
    fireEvent.click(await screen.findByRole("button", { name: "Update now" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not update.");
    postStatus = 200;
    fireEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(await screen.findByText("Database up to date")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offline: says it could not check", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<DatabaseUpdateRow />);
    expect(await screen.findByText("Could not check")).toBeInTheDocument();
  });
});

describe("DatabaseUpdateBanner", () => {
  it("asks for the update and reloads the screen once it is done", async () => {
    const onUpdated = vi.fn();
    render(<DatabaseUpdateBanner onUpdated={onUpdated} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update now" }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
  });

  it("shows nothing when up to date, signed out or offline", async () => {
    for (const answer of [async () => Response.json({ upToDate: true, pending: [] }), async () => Response.json({ error: "Unauthorized" }, { status: 401 }), async () => { throw new TypeError("x"); }]) {
      const fetchMock = vi.fn(answer);
      vi.stubGlobal("fetch", fetchMock);
      const { container } = render(<DatabaseUpdateBanner onUpdated={() => {}} />);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(container).toBeEmptyDOMElement();
      cleanup();
    }
  });
});
