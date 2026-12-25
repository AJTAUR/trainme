"use client";

import Modal from "@/components/ui/Modal";

/** Quit (✕): save what was done, throw it away, or carry on. */
export function QuitSheet({ loggedSets, onSave, onDiscard, onResume }: { loggedSets: number; onSave: () => void; onDiscard: () => void; onResume: () => void }) {
  return (
    <Modal title="Leave this workout?" variant="sheet" onClose={onResume}>
      <div className="space-y-3 px-5 pb-5 pt-2">
        <p className="text-[16px] text-muted">
          {loggedSets > 0
            ? `${loggedSets} ${loggedSets === 1 ? "set is" : "sets are"} logged. Save them and your workout counts for today.`
            : "No sets are logged yet. Saving now keeps a record but does not count toward your streak."}
        </p>
        <button type="button" onClick={onSave} className="min-h-14 w-full rounded-full bg-primary text-[17px] font-bold text-primary-ink">Save &amp; exit</button>
        <button type="button" data-autofocus onClick={onResume} className="min-h-14 w-full rounded-full border border-line text-[17px] font-semibold">Resume</button>
        <button type="button" onClick={onDiscard} className="min-h-14 w-full rounded-full text-[17px] font-semibold text-danger">Discard workout</button>
      </div>
    </Modal>
  );
}
