import type { ReactNode } from "react";
import {
  BallIcon, BandsIcon, BenchIcon, BodyweightIcon, CablesIcon, DumbbellIcon, KettlebellIcon, MachinesIcon,
} from "@/components/icons";
import type { Equipment, EquipmentId } from "@/lib/workout/sections";

export function EquipmentIcon({ id, size = 20 }: { id: EquipmentId; size?: number }) {
  const icons: Record<EquipmentId, ReactNode> = {
    bench: <BenchIcon size={size} />, cables: <CablesIcon size={size} />, dumbbells: <DumbbellIcon size={size} />,
    machines: <MachinesIcon size={size} />, barbell: <DumbbellIcon size={size} weight="bold" />,
    kettlebells: <KettlebellIcon size={size} />, bands: <BandsIcon size={size} />, balls: <BallIcon size={size} />,
    roller: <KettlebellIcon size={size} />, bodyweight: <BodyweightIcon size={size} />,
  };
  return <span aria-hidden="true" className="inline-flex shrink-0">{icons[id]}</span>;
}

/** "Dumbbells · up to 40 lbs" for the heaviest-dumbbell line, plain label otherwise. */
export function equipmentText(e: Equipment): string {
  return e.id === "dumbbells" && e.maxWeight ? `${e.label} up to ${e.maxWeight} ${e.unit === "kg" ? "kg" : "lbs"}` : e.label;
}

/** Small chips with an icon each (cards). */
export function EquipmentChips({ equipment }: { equipment: Equipment[] }) {
  if (!equipment.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Equipment">
      {equipment.map((e) => (
        <li key={e.id} className="inline-flex h-7 items-center gap-1 rounded-full bg-chip px-2.5 text-[13px] font-medium text-ink">
          <EquipmentIcon id={e.id} size={16} />
          {e.label}
        </li>
      ))}
    </ul>
  );
}
