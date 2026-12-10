export type StreakData = { current: number; longest: number; total: number; daysSinceLastMiss: number | null; bonus: number };

export default function StreakCard({ streak }: { streak: StreakData }) {
  const cell = (label: string, value: string | number) => (
    <div className="flex-1 rounded-lg bg-slate-800 p-3 text-center">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-slate-400">{label}</div>
    </div>
  );
  return (
    <section aria-label="Streak" className="rounded-xl bg-slate-900 p-3">
      <div className="flex gap-2">
        {cell("Current", streak.current)}
        {cell("Longest", streak.longest)}
        {cell("Total", streak.total)}
      </div>
      <p className="mt-2 text-center text-sm text-slate-300">
        {streak.daysSinceLastMiss === null ? "No misses yet" : `${streak.daysSinceLastMiss} days since last miss`}
      </p>
      <p className="text-center text-xs text-slate-400">Bonus workouts: {streak.bonus}</p>
    </section>
  );
}
