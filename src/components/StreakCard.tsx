export type StreakData = { current: number; longest: number; total: number; daysSinceLastMiss: number | null; bonus: number };

export default function StreakCard({ streak }: { streak: StreakData }) {
  const cell = (label: string, value: string | number) => (
    <div className="flex-1 rounded-field bg-chip px-2 py-3 text-center">
      <div className="text-[28px] font-bold leading-8 tabular-nums">{value}</div>
      <div className="mt-0.5 text-xs font-medium text-muted">{label}</div>
    </div>
  );
  return (
    <section aria-label="Streak" className="rounded-card bg-surface p-4 shadow-soft">
      <div className="flex gap-2">
        {cell("Current", streak.current)}
        {cell("Longest", streak.longest)}
        {cell("Total", streak.total)}
      </div>
      <p className="mt-3 text-center text-[15px] font-medium">
        {streak.daysSinceLastMiss === null ? "No misses yet" : `${streak.daysSinceLastMiss} days since last miss`}
      </p>
      <p className="text-center text-xs text-muted">Bonus workouts: {streak.bonus}</p>
    </section>
  );
}
