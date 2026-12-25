"use client";

import { useState, type ReactNode } from "react";
import { MoreIcon } from "@/components/icons";
import Modal from "./Modal";

export type MenuItem = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean };

/**
 * A "⋯" button (44px) that opens an action sheet (Edit, Duplicate, Delete...). It is the accessible
 * way to reach what the gestures do. A sheet, not a popover, so it is never clipped by a card.
 */
export default function MenuButton({ label, title, items }: { label: string; title: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-chip"
      >
        <MoreIcon size={26} weight="bold" />
      </button>
      {open && (
        <Modal title={title} variant="sheet" onClose={() => setOpen(false)}>
          <ul className="px-3 pb-3 pt-2">
            {items.map((it) => (
              <li key={it.label}>
                <button
                  type="button"
                  onClick={() => { setOpen(false); it.onSelect(); }}
                  className={`flex min-h-[52px] w-full items-center gap-3 rounded-field px-3 text-left text-[17px] font-medium active:bg-chip ${it.danger ? "text-danger" : "text-ink"}`}
                >
                  {it.icon}
                  {it.label}
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => setOpen(false)} className="mt-1 flex min-h-12 w-full items-center justify-center rounded-field bg-chip font-semibold">
                Cancel
              </button>
            </li>
          </ul>
        </Modal>
      )}
    </>
  );
}
