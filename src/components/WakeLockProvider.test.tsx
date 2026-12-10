import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { WakeLockHandle } from "@/lib/wakeLock";
import type { ActiveWorkout } from "@/lib/sync/types";

const handles: (WakeLockHandle & { release: ReturnType<typeof vi.fn> })[] = [];
let nextHeld: boolean[] = [];
const acquireWakeLock = vi.fn(async () => {
  const held = nextHeld.shift() ?? true;
  const h = { held, method: held ? "api" as const : "none" as const, acquiring: false, onChange: () => () => {}, release: vi.fn() };
  handles.push(h);
  return h;
});
vi.mock("@/lib/wakeLock", () => ({ acquireWakeLock: () => acquireWakeLock() }));
let stored: ActiveWorkout | null = null;
vi.mock("@/lib/sync/localStore", () => ({ loadActiveSession: async () => stored }));

import { WakeLockProvider, useWakeLockControl } from "./WakeLockProvider";

let control: ReturnType<typeof useWakeLockControl>;
function Probe() {
  const c = useWakeLockControl();
  // eslint-disable-next-line react-hooks/globals -- test probe exposes the context
  control = c;
  return <p>{c.held ? "held" : c.warning ?? "none"}</p>;
}
function App() {
  const [show, setShow] = useState(true);
  return (
    <WakeLockProvider>
      {show && <Probe />}
      <button onClick={() => setShow(false)}>leave</button>
    </WakeLockProvider>
  );
}

beforeEach(() => { handles.length = 0; nextHeld = []; acquireWakeLock.mockClear(); stored = null; });
afterEach(cleanup);

describe("WakeLockProvider", () => {
  it("a failed lock shows the warning; retry() re-acquires even though a handle exists", async () => {
    nextHeld = [false, true];
    render(<App />);
    act(() => control.activate(true));
    expect(await screen.findByText("Screen may lock during your workout")).toBeInTheDocument();
    act(() => control.retry());
    await waitFor(() => expect(screen.getByText("held")).toBeInTheDocument());
    expect(acquireWakeLock).toHaveBeenCalledTimes(2);
    expect(handles[0].release).toHaveBeenCalled();
    act(() => control.retry()); // already held: no extra request
    expect(acquireWakeLock).toHaveBeenCalledTimes(2);
  });

  it("stays held when the workout screen unmounts (route change); released only by stop()", async () => {
    render(<App />);
    act(() => control.activate(true));
    await waitFor(() => expect(handles).toHaveLength(1));
    const keep = control;
    act(() => screen.getByText("leave").click());
    expect(handles[0].release).not.toHaveBeenCalled();
    act(() => keep.stop());
    await waitFor(() => expect(handles[0].release).toHaveBeenCalled());
  });

  it("re-acquires on app load when an open workout is stored (e.g. reload on another tab)", async () => {
    const now = new Date().toISOString();
    stored = {
      session: { id: "s", status: "active", startedAt: now, endedAt: null, pausedMs: 0, timezone: "UTC", updatedAt: now },
      exercises: [], sets: [],
    };
    render(<App />);
    await waitFor(() => expect(acquireWakeLock).toHaveBeenCalledTimes(1));
  });
});
