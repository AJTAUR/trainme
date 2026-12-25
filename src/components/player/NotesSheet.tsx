"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";

/** The workout's note for this exercise, and a note of your own for the set you are on. */
export function NotesSheet({ name, templateNote, setNumber, initial, canNote, onSave, onClose }: {
  name: string; templateNote?: string; setNumber: number; initial: string; canNote: boolean; onSave: (text: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <Modal title="Notes" variant="sheet" onClose={onClose}>
      <div className="space-y-4 px-5 pb-5 pt-2">
        <p className="text-[15px] text-muted">{name}</p>
        {templateNote && <p className="rounded-field bg-chip p-3 text-[16px]">{templateNote}</p>}
        {canNote ? (
          <label className="block space-y-1">
            <span className="text-[14px] font-semibold text-muted">Your note for set {setNumber}</span>
            <textarea
              value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={500}
              className="w-full rounded-field border border-line bg-surface p-3 text-[17px]"
            />
          </label>
        ) : <p className="text-muted">Skipped sets cannot carry a note.</p>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onClose} className="min-h-14 rounded-full border border-line text-[17px] font-semibold">Close</button>
          <button type="button" disabled={!canNote} onClick={() => onSave(text)} className="min-h-14 rounded-full bg-primary text-[17px] font-bold text-primary-ink disabled:opacity-50">Save note</button>
        </div>
      </div>
    </Modal>
  );
}
