/**
 * A small front/back body map drawn for TrainMe (no outside code or artwork). Muscles use the
 * names of the exercise library (free-exercise-db). Worked muscles are filled in the accent color,
 * helping ones lighter.
 */
type Shape = { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot?: number } | { kind: "rect"; x: number; y: number; w: number; h: number; r: number };
const E = (cx: number, cy: number, rx: number, ry: number, rot = 0): Shape => ({ kind: "ellipse", cx, cy, rx, ry, rot });
const R = (x: number, y: number, w: number, h: number, r = 4): Shape => ({ kind: "rect", x, y, w, h, r });

const FRONT: Record<string, Shape[]> = {
  neck: [R(46, 24, 8, 9, 3)],
  shoulders: [E(31, 42, 6.5, 6.5), E(69, 42, 6.5, 6.5)],
  chest: [E(42, 52, 9, 7), E(58, 52, 9, 7)],
  biceps: [E(24, 58, 4.5, 9, 8), E(76, 58, 4.5, 9, -8)],
  forearms: [E(21, 83, 4, 11, 6), E(79, 83, 4, 11, -6)],
  abdominals: [R(43, 62, 14, 30, 6)],
  abductors: [E(33, 104, 4, 8), E(67, 104, 4, 8)],
  adductors: [E(46, 126, 3.5, 12), E(54, 126, 3.5, 12)],
  quadriceps: [E(40, 132, 7, 19), E(60, 132, 7, 19)],
  calves: [E(40, 172, 5, 15), E(60, 172, 5, 15)],
};
const BACK: Record<string, Shape[]> = {
  neck: [R(46, 24, 8, 9, 3)],
  traps: [E(50, 40, 12, 7)],
  shoulders: [E(31, 42, 6.5, 6.5), E(69, 42, 6.5, 6.5)],
  triceps: [E(24, 58, 4.5, 9, 8), E(76, 58, 4.5, 9, -8)],
  forearms: [E(21, 83, 4, 11, 6), E(79, 83, 4, 11, -6)],
  lats: [E(39, 64, 6.5, 13, -8), E(61, 64, 6.5, 13, 8)],
  "middle back": [R(44, 50, 12, 16, 5)],
  "lower back": [R(43, 70, 14, 18, 6)],
  glutes: [E(42, 102, 8.5, 8), E(58, 102, 8.5, 8)],
  abductors: [E(33, 104, 4, 8), E(67, 104, 4, 8)],
  hamstrings: [E(40, 132, 7, 19), E(60, 132, 7, 19)],
  calves: [E(40, 172, 5, 15), E(60, 172, 5, 15)],
};

const BODY: Shape[] = [
  E(50, 15, 9, 10), R(46, 24, 8, 10, 3), R(32, 34, 36, 62, 14), R(34, 92, 32, 24, 10),
  R(19, 36, 11, 36, 5.5), R(70, 36, 11, 36, 5.5), R(16, 70, 10, 38, 5), R(74, 70, 10, 38, 5),
  R(33, 112, 16, 50, 8), R(51, 112, 16, 50, 8), R(34, 158, 13, 40, 6.5), R(53, 158, 13, 40, 6.5),
];

function draw(s: Shape, props: { fill: string; opacity?: number; key: string; "data-muscle"?: string; "data-level"?: string }) {
  const { key, ...rest } = props;
  if (s.kind === "ellipse") {
    return <ellipse key={key} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} transform={s.rot ? `rotate(${s.rot} ${s.cx} ${s.cy})` : undefined} {...rest} />;
  }
  return <rect key={key} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} {...rest} />;
}

/** Which of the library's muscle names a side of the body can show. */
export const MAPPED_MUSCLES = [...new Set([...Object.keys(FRONT), ...Object.keys(BACK)])];

function Side({ label, regions, primary, secondary }: { label: string; regions: Record<string, Shape[]>; primary: Set<string>; secondary: Set<string> }) {
  return (
    <figure className="flex flex-1 flex-col items-center gap-1">
      <svg viewBox="0 0 100 200" className="h-56 w-auto" role="img" aria-label={`${label} view`}>
        {BODY.map((s, i) => draw(s, { fill: "var(--chip)", key: `b${i}` }))}
        {Object.entries(regions).flatMap(([name, shapes]) => shapes.map((s, i) => {
          const main = primary.has(name);
          const help = !main && secondary.has(name);
          return draw(s, {
            key: `${name}${i}`, "data-muscle": name, "data-level": main ? "primary" : help ? "secondary" : "none",
            fill: main ? "var(--accent)" : help ? "var(--accent)" : "var(--line)",
            opacity: main ? 1 : help ? 0.4 : 0.7,
          });
        }))}
      </svg>
      <figcaption className="text-[13px] font-semibold text-muted">{label}</figcaption>
    </figure>
  );
}

export function BodyMap({ primary, secondary = [] }: { primary: string[]; secondary?: string[] }) {
  const p = new Set(primary.map((m) => m.toLowerCase()));
  const s = new Set(secondary.map((m) => m.toLowerCase()));
  return (
    <div className="flex gap-2" data-testid="body-map">
      <Side label="Front" regions={FRONT} primary={p} secondary={s} />
      <Side label="Back" regions={BACK} primary={p} secondary={s} />
    </div>
  );
}
