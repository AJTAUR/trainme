import type { Db } from "@/db/client";
import type { TemplateKind } from "@/db/schema";
import { addDays, plannedOn } from "@/lib/schedule";
import { listTemplates, type Template } from "@/lib/templates";
import type { Equipment } from "@/lib/workout/sections";
import type { OwnerContext } from "./ownerContext";
import { getSchedule } from "./scheduleApi";

/** What a workout card shows. */
export type WorkoutCard = {
  id: string; name: string; kind: TemplateKind;
  minutes: number;
  /** True when `minutes` is calculated from the sets, false when the owner typed it. */
  minutesEstimated: boolean;
  exerciseCount: number;
  equipment: Equipment[];
};
/** `workouts` is empty on a scheduled day that has no particular workout assigned: any saved workout will do. */
export type PlannedDay = { date: string; scheduled: boolean; workouts: WorkoutCard[] };

const toCard = (t: Template): WorkoutCard => ({
  id: t.id, name: t.name, kind: t.kind, minutes: t.durationMins ?? t.estimatedMinutes, minutesEstimated: t.durationMins === null,
  exerciseCount: t.items.length, equipment: t.equipment,
});

export async function listWorkouts(db: Db, kind?: TemplateKind): Promise<WorkoutCard[]> {
  return (await listTemplates(db)).filter((t) => kind === undefined || t.kind === kind).map(toCard);
}

/** The plan as a function of the date, so a range needs one read. */
async function planner(db: Db, ctx: OwnerContext): Promise<(date: string) => PlannedDay> {
  const { versions, overrides } = await getSchedule(db, ctx);
  const cards = new Map((await listWorkouts(db)).map((w) => [w.id, w]));
  return (date) => {
    const { scheduled, templateId } = plannedOn(date, versions, overrides);
    const card = templateId === null ? undefined : cards.get(templateId);
    return { date, scheduled, workouts: card ? [card] : [] };
  };
}

export async function plannedForDate(db: Db, ctx: OwnerContext, date: string): Promise<PlannedDay> {
  return (await planner(db, ctx))(date);
}

/** The scheduled days among `days` days starting today. */
export async function upcomingWorkouts(db: Db, ctx: OwnerContext, days: number): Promise<{ today: string; days: PlannedDay[] }> {
  const plan = await planner(db, ctx);
  const dates = Array.from({ length: days }, (_, i) => addDays(ctx.today, i));
  return { today: ctx.today, days: dates.map(plan).filter((d) => d.scheduled) };
}
