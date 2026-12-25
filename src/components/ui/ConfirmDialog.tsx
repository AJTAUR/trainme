"use client";

import type { ReactNode } from "react";
import Modal from "./Modal";

/** "Are you sure?" dialog. Cancel has the initial focus; the destructive button is red. */
export default function ConfirmDialog({ title, children, confirmLabel, cancelLabel = "Cancel", danger = false, busy = false, onConfirm, onCancel }: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel} role="alertdialog">
      {children && <div className="mt-2 text-[16px] text-muted">{children}</div>}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" data-autofocus onClick={onCancel} className="min-h-12 rounded-field bg-chip font-semibold">{cancelLabel}</button>
        <button
          type="button" disabled={busy} onClick={onConfirm}
          className={`min-h-12 rounded-field font-semibold text-white disabled:opacity-60 ${danger ? "bg-danger" : "bg-primary"}`}
        >
          {busy ? "…" : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
