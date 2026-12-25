import { emphasize } from "@/lib/workout/targetLine";

/** A target line with its numbers in the accent color ("10 reps with 30 lbs"). */
export function TargetLine({ line, className = "" }: { line: string; className?: string }) {
  return (
    <p className={className} aria-label={line}>
      {emphasize(line).map((p, i) => (p.strong ? <span key={i} className="font-bold text-accent">{p.text}</span> : <span key={i}>{p.text}</span>))}
    </p>
  );
}
