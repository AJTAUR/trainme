import type { ReactNode } from "react";
import { ChevronRightIcon, DumbbellIcon } from "@/components/icons";
import type { WorkoutCard } from "@/lib/home/workoutsApi";
import { EquipmentChips } from "./Equipment";

/** Name, "N mins", exercise count and equipment chips of a workout. */
export function minutesText(card: Pick<WorkoutCard, "minutes" | "minutesEstimated">) {
  return `${card.minutesEstimated ? "~" : ""}${card.minutes} mins`;
}

export default function WorkoutCardBody({ card, trailing }: { card: WorkoutCard; trailing?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 p-4">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-field bg-primary/10 text-primary">
        <DumbbellIcon size={26} />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="truncate text-[17px] font-semibold leading-6">{card.name}</p>
          <p className="text-[14px] text-muted">
            {minutesText(card)} · {card.exerciseCount} {card.exerciseCount === 1 ? "exercise" : "exercises"}
          </p>
        </div>
        <EquipmentChips equipment={card.equipment} />
      </div>
      {trailing ?? <ChevronRightIcon size={18} className="mt-3 shrink-0 text-muted" />}
    </div>
  );
}
