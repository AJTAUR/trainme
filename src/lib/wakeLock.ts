export type WakeLockMethod = "api" | "video" | "none";
export type WakeLockState = { held: boolean; method: WakeLockMethod };
export type WakeLockHandle = {
  readonly held: boolean;
  readonly method: WakeLockMethod;
  onChange(cb: (s: WakeLockState) => void): () => void;
  release(): void;
};

// ~1.6KB black 16x16 1s H.264 baseline MP4, no audio.
const VIDEO_SRC = "data:video/mp4;base64,AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQAAAudtb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAAAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAB6XRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAEAAAABAAAAAAAYVtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAAEAAAAAAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAEwbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA8HN0YmwAAACkc3RzZAAAAAAAAAABAAAAlGF2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAEAAQAEgAAABIAAAAAAAAAAEVTGF2YzYwLjMxLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAY//8AAAAuYXZjQwFCwAr/4QAWZ0LACtkewEQAAAMABAAAAwAIPEiZIAEABWjLg8sgAAAAEHBhc3AAAAABAAAAAQAAABBzdHRzAAAAAAAAAAAAAAAQc3RzYwAAAAAAAAAAAAAAFHN0c3oAAAAAAAAAAAAAAAAAAAAQc3RjbwAAAAAAAAAAAAAAKG12ZXgAAAAgdHJleAAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjAuMTYuMTAwAAAAaG1vb2YAAAAQbWZoZAAAAAAAAAABAAAAUHRyYWYAAAAcdGZoZAACADgAAAABAABAAAAAAoYBAQAAAAAAFHRmZHQBAAAAAAAAAAAAAAAAAAAYdHJ1bgAAAAUAAAABAAAAcAIAAAAAAAKObWRhdAAAAnAGBf//bNxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBX///w9FAAFC34AAAABDbWZyYQAAACt0ZnJhAQAAAAAAAAEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAwMBAQEAAAAQbWZybwAAAAAAAABD";

type Sentinel = EventTarget & { release(): Promise<void> };

/**
 * Acquire a screen wake lock. Call from a user gesture (e.g. Start workout) so the
 * video fallback's play() is allowed on iOS. Re-acquires on visibilitychange visible.
 */
export async function acquireWakeLock(): Promise<WakeLockHandle> {
  let state: WakeLockState = { held: false, method: "none" };
  let sentinel: Sentinel | null = null;
  let video: HTMLVideoElement | null = null;
  let disposed = false;
  const listeners = new Set<(s: WakeLockState) => void>();

  const set = (next: WakeLockState) => {
    if (next.held === state.held && next.method === state.method) return;
    state = next;
    listeners.forEach((cb) => cb(state));
  };

  const removeVideo = () => {
    if (!video) return;
    try { video.pause(); } catch { /* ignore */ }
    video.remove();
    video = null;
  };

  async function tryApi(): Promise<boolean> {
    const wl = typeof navigator !== "undefined" ? navigator.wakeLock : undefined;
    if (!wl || typeof wl.request !== "function") return false;
    try {
      const s = (await wl.request("screen")) as unknown as Sentinel;
      if (disposed) { void s.release().catch(() => {}); return false; }
      sentinel = s;
      s.addEventListener("release", () => {
        if (sentinel === s) {
          sentinel = null;
          if (state.method === "api") set({ held: false, method: "none" });
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  async function tryVideo(): Promise<boolean> {
    if (typeof document === "undefined") return false;
    if (video) return true;
    const v = document.createElement("video");
    v.setAttribute("muted", "");
    v.muted = true;
    v.setAttribute("playsinline", "");
    v.playsInline = true;
    v.setAttribute("loop", "");
    v.loop = true;
    v.setAttribute("aria-hidden", "true");
    v.tabIndex = -1;
    v.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none;";
    v.src = VIDEO_SRC;
    document.body.appendChild(v);
    try {
      await v.play();
      if (disposed) { v.remove(); return false; }
      video = v;
      return true;
    } catch {
      v.remove();
      return false;
    }
  }

  async function acquire() {
    if (disposed) return;
    if (await tryApi()) { removeVideo(); set({ held: true, method: "api" }); return; }
    if (disposed) return;
    if (await tryVideo()) { set({ held: true, method: "video" }); return; }
    set({ held: false, method: "none" });
  }

  const onVisibility = () => {
    if (disposed || document.visibilityState !== "visible") return;
    // API locks are released when hidden; video may be paused by the OS.
    if (state.method === "api" && sentinel) return;
    if (state.method === "video" && video) {
      void video.play().catch(() => {});
      return;
    }
    void acquire();
  };
  document.addEventListener("visibilitychange", onVisibility);

  await acquire();

  return {
    get held() { return state.held; },
    get method() { return state.method; },
    onChange(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    release() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      const s = sentinel;
      sentinel = null;
      if (s) void s.release().catch(() => {});
      removeVideo();
      listeners.clear();
    },
  };
}
