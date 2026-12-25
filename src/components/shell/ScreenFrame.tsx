"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeftIcon, CloseIcon } from "@/components/icons";

/**
 * Full-screen route frame (no tab bar): safe-area top bar (close left, centred title, optional
 * action right), a scrolling body and an optional bottom action bar. All three are flex children
 * of the fixed app container, so nothing relies on position:fixed against the document.
 */
export default function ScreenFrame({ title, closeHref, onClose, closeIcon = "close", action, bottom, bare = false, children, bodyClassName = "" }: {
  title?: ReactNode;
  closeHref?: string;
  onClose?: () => void;
  closeIcon?: "close" | "back";
  action?: ReactNode;
  /** Fixed bottom action bar (primary CTA). */
  bottom?: ReactNode;
  /** No top bar at all (login, setup): only the safe-area gap. */
  bare?: boolean;
  children: ReactNode;
  bodyClassName?: string;
}) {
  const Icon = closeIcon === "back" ? ChevronLeftIcon : CloseIcon;
  const closeCls = "flex h-11 w-11 items-center justify-center rounded-full text-ink active:bg-chip";
  const close = closeHref
    ? <Link href={closeHref} aria-label={closeIcon === "back" ? "Back" : "Close"} className={closeCls}><Icon /></Link>
    : onClose
      ? <button type="button" onClick={onClose} aria-label={closeIcon === "back" ? "Back" : "Close"} className={closeCls}><Icon /></button>
      : <span className="h-11 w-11" />;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-frame>
      {bare ? (
        <div style={{ height: "var(--safe-top)" }} className="shrink-0" />
      ) : (
        <header className="shrink-0 bg-canvas" style={{ paddingTop: "var(--safe-top)" }}>
          <div className="grid h-14 grid-cols-[44px_1fr_44px] items-center gap-1 px-3">
            {close}
            <h1 className="truncate text-center text-[17px] font-semibold">{title}</h1>
            <div className="flex h-11 min-w-11 items-center justify-end">{action}</div>
          </div>
        </header>
      )}
      <div className={`page-body ${bodyClassName}`}>{children}</div>
      {bottom && (
        <div
          className="shrink-0 border-t border-line bg-surface px-4 pt-3"
          style={{ paddingBottom: "calc(var(--safe-bottom) + 12px)" }}
        >
          {bottom}
        </div>
      )}
    </div>
  );
}
