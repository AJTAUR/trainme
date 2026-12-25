"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  OPEN_PX, initialGesture, step, type GestureEffect, type GestureEvent, type GestureState,
} from "@/lib/ui/gestures";

/**
 * A list card with the owner's gestures: press and hold (`onLongPress`), swipe left to reveal a red
 * action (`onAction`), tap (`onTap`, or follow a link inside). The logic is the pure machine in
 * src/lib/ui/gestures.ts; this component only wires pointer events, one timer and the transform.
 * `open` is controlled so a list can keep a single row open.
 */
export default function SwipeRow({ children, open, onOpenChange, onLongPress, onAction, actionLabel = "Delete", label, onTap }: {
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLongPress: () => void;
  onAction: () => void;
  actionLabel?: string;
  /** Names the row for assistive tech (the action button reads "Delete <label>"). */
  label: string;
  onTap?: () => void;
}) {
  const [view, setView] = useState<GestureState>(() => initialGesture(open));
  const g = useRef<GestureState>(view);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const self = useRef<(e: GestureEvent) => void>(() => {});
  const cb = useRef({ onLongPress, onOpenChange, onTap });
  useEffect(() => { cb.current = { onLongPress, onOpenChange, onTap }; });

  const dispatch = useCallback((e: GestureEvent) => {
    const { state, effects } = step(g.current, e);
    g.current = state;
    for (const fx of effects as GestureEffect[]) {
      if (fx.type === "startTimer") timer.current = setTimeout(() => self.current({ type: "timer" }), fx.ms);
      else if (fx.type === "cancelTimer") { if (timer.current) clearTimeout(timer.current); timer.current = null; }
      else if (fx.type === "vibrate") { try { navigator.vibrate?.(fx.ms); } catch { /* not supported */ } }
      else if (fx.type === "longPress") { suppressClick.current = true; cb.current.onLongPress(); }
      else if (fx.type === "settled") { suppressClick.current = true; cb.current.onOpenChange(fx.open); }
      else if (fx.type === "tap") {
        // An open row: a tap closes it instead of opening the card.
        if (g.current.base !== 0) { suppressClick.current = true; self.current({ type: "close" }); cb.current.onOpenChange(false); }
        else cb.current.onTap?.();
      }
    }
    setView(g.current);
  }, []);

  useEffect(() => { self.current = dispatch; }, [dispatch]);

  // The parent owns `open` (one row open at a time, closed by outside taps).
  useEffect(() => {
    if (g.current.phase !== "idle") return;
    const isOpen = g.current.base !== 0;
    if (open !== isOpen) dispatch({ type: open ? "open" : "close" });
  }, [open, dispatch]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) cb.current.onOpenChange(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const { phase, offset } = view;
  const dragging = phase === "swiping";
  return (
    <div ref={root} className="relative overflow-hidden rounded-card">
      <button
        type="button"
        aria-label={`${actionLabel} ${label}`}
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        onClick={() => { cb.current.onOpenChange(false); onAction(); }}
        className="absolute inset-y-0 right-0 flex items-center justify-center bg-danger text-[15px] font-semibold text-white"
        style={{ width: OPEN_PX, visibility: offset === 0 ? "hidden" : "visible" }}
      >
        {actionLabel}
      </button>
      <div
        data-row-surface
        data-phase={phase}
        className="relative select-none bg-surface"
        style={{
          transform: `translateX(${offset}px) scale(${phase === "pressing" || phase === "longpressed" ? 0.98 : 1})`,
          transition: dragging ? "none" : "transform 180ms ease",
          touchAction: "pan-y",
          WebkitTouchCallout: "none",
        }}
        onPointerDown={(e) => { if (e.button === 0 || e.pointerType === "touch") { suppressClick.current = false; dispatch({ type: "down", x: e.clientX, y: e.clientY }); } }}
        onPointerMove={(e) => dispatch({ type: "move", x: e.clientX, y: e.clientY })}
        onPointerUp={() => dispatch({ type: "up" })}
        onPointerCancel={() => dispatch({ type: "cancel" })}
        onPointerLeave={(e) => { if (e.pointerType === "mouse" && g.current.phase === "pressing") dispatch({ type: "cancel" }); }}
        onContextMenu={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (suppressClick.current || g.current.base !== 0) { e.preventDefault(); e.stopPropagation(); suppressClick.current = false; }
        }}
      >
        {children}
      </div>
    </div>
  );
}
