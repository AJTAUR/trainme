"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Open modals, last = on top: only the top one reacts to the keyboard. */
const stack: object[] = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal: role=dialog + aria-modal, focus moves in and is trapped (Tab cycles), Escape
 * and a tap on the backdrop close it, focus returns to what opened it. `sheet` slides from the
 * bottom (above the home indicator), `center` is a dialog box.
 */
export default function Modal({ title, onClose, variant = "center", role = "dialog", children, hideTitle = false }: {
  title: string;
  onClose: () => void;
  variant?: "center" | "sheet";
  role?: "dialog" | "alertdialog";
  children: ReactNode;
  hideTitle?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const me = {};
    stack.push(me);
    const opener = document.activeElement as HTMLElement | null;
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    // Prefer the safe choice (Cancel / first control) over a destructive button.
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0] ?? box).focus();
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !box.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !box.contains(active))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      stack.splice(stack.indexOf(me), 1);
      opener?.focus?.();
    };
  }, []);

  const sheet = variant === "sheet";
  // In a portal: a transformed ancestor (a swiped card) would otherwise become the "fixed" containing block.
  return createPortal(
    <div
      className={`fixed inset-0 z-[70] mx-auto flex max-w-[560px] bg-ink/40 ${sheet ? "items-end" : "items-center justify-center px-6"}`}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={ref}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={sheet
          ? "flex max-h-[88%] w-full flex-col rounded-t-sheet bg-surface shadow-float outline-none"
          : "w-full max-w-sm rounded-card bg-surface p-5 shadow-float outline-none"}
        style={sheet ? { paddingBottom: "var(--safe-bottom)" } : undefined}
      >
        <h2 id={titleId} className={hideTitle ? "sr-only" : sheet ? "px-5 pt-5 text-[20px] font-bold" : "text-[20px] font-bold"}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
