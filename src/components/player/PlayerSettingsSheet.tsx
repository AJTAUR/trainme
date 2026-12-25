"use client";

import { CloseIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { PlayerSettings } from "@/lib/workout/player";
import { Stepper } from "./Stepper";

function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-field py-1 text-left">
      <span className="min-w-0">
        <span className="block text-[17px] font-semibold">{label}</span>
        {hint && <span className="block text-[14px] text-muted">{hint}</span>}
      </span>
      <span aria-hidden className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors ${on ? "bg-primary" : "bg-line"}`}>
        <span className={`h-6 w-6 rounded-full bg-white shadow-soft transition-transform ${on ? "translate-x-6" : ""}`} />
      </span>
    </button>
  );
}

/** Player settings: haptics, 10-second warning, auto-end, rest and get-ready lengths. */
export function PlayerSettingsSheet({ settings, canVibrate, onChange, onRestSec, onClose }: {
  settings: PlayerSettings; canVibrate: boolean; onChange: (s: PlayerSettings) => void; onRestSec: (n: number) => void; onClose: () => void;
}) {
  const set = <K extends keyof PlayerSettings>(k: K, v: PlayerSettings[K]) => onChange({ ...settings, [k]: v });
  return (
    <Modal title="Player settings" variant="sheet" onClose={onClose} hideTitle>
      <div className="flex items-center justify-between px-5 pt-5">
        <h2 aria-hidden className="text-[22px] font-bold">Player settings</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full bg-chip"><CloseIcon size={20} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-5 pb-5 pt-2">
        <Switch label="Haptic feedback" hint={canVibrate ? "Vibrate on alerts" : "This phone does not allow web apps to vibrate"} on={settings.haptics} onChange={(v) => set("haptics", v)} />
        <Switch label="10-second warning" hint="A beep when a timed set has 10 seconds left" on={settings.warnAtTen} onChange={(v) => set("warnAtTen", v)} />
        <Switch label="Auto-end timed sets" hint="A timed set completes itself at 0:00" on={settings.autoEndTimed} onChange={(v) => set("autoEndTimed", v)} />
        <Switch label="Rest between sets" on={settings.restEnabled} onChange={(v) => set("restEnabled", v)} />
        <div className="space-y-5 pt-4">
          <Stepper label="Rest (seconds)" value={settings.restSec} onChange={onRestSec} min={10} max={600} step={5} />
          <Stepper label="Superset rest (seconds)" value={settings.supersetRestSec} onChange={(n) => set("supersetRestSec", n)} min={0} max={120} step={5} />
          <Stepper label="Get ready (seconds)" value={settings.getReadySec} onChange={(n) => set("getReadySec", n)} min={0} max={30} step={1} />
        </div>
      </div>
    </Modal>
  );
}
