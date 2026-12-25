/**
 * Finds the exercise-bank entry meant by a workout's own exercise name ("DB Overhead Press").
 * A wrong match is worse than none (the importer then creates a custom exercise with the owner's
 * name), so other equipment or another variant (incline, reverse, ...) never matches.
 */

export type BankEntry = { id: string; name: string; equipment: string | null };
export type Match = { entry: BankEntry; /** 0..1, 1 = the same name after normalization */ score: number };

export const CUSTOM_PREFIX = "custom_";
export const MATCH_THRESHOLD = 0.75;

/** Spellings joined or replaced before splitting into words. */
const PHRASES: [RegExp, string][] = [
  [/\b(push|pull|chin|sit|step) ?ups?\b/g, "$1up"], [/\b(pull|push) ?downs?\b/g, "$1down"], [/\bdead ?lifts?\b/g, "deadlift"],
  [/\b(?:overhead|military) press(?:es)?\b/g, "shoulder press"], [/\bpec (?:deck|dec)\b/g, "butterfly"],
  [/\brdls?\b/g, "romanian deadlift"], [/\bhyperextensions?\b/g, "back extension"],
];
const WORDS: Record<string, string> = {
  db: "dumbbell", dbs: "dumbbell", bb: "barbell", kb: "kettlebell", leverage: "machine", military: "shoulder", smith: "smith",
  triceps: "tricep", biceps: "bicep", abs: "ab", flye: "fly", flyes: "fly", flies: "fly", calves: "calf", bodyweight: "",
};
const STOP = new Set(["", "the", "a", "an", "with", "on", "of", "and", "to", "for", "using"]);

function singular(word: string): string {
  if (/(?:ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  return /[^siu]s$/.test(word) ? word.slice(0, -1) : word;
}

/** Lower case, no accents or punctuation, singular words, common abbreviations and spellings unified. */
export function normalizeName(name: string): string {
  let text = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const [re, to] of PHRASES) text = text.replace(re, to);
  return text.split(" ").map((w) => singular(WORDS[w] ?? w)).filter((w) => !STOP.has(w)).join(" ");
}

/** Everyday names whose dataset name has extra words. Both sides are normalized before comparing. */
const ALIASES = new Map(([
  ["Lat Pulldown", "Wide-Grip Lat Pulldown"], ["Bench Press", "Barbell Bench Press - Medium Grip"],
  ["Barbell Bench Press", "Barbell Bench Press - Medium Grip"], ["Squat", "Barbell Squat"], ["Cable Row", "Seated Cable Rows"],
  ["Seated Row", "Seated Cable Rows"], ["Deadlift", "Barbell Deadlift"], ["Barbell RDL", "Romanian Deadlift"],
] as const).map(([from, to]) => [normalizeName(from), normalizeName(to)]));
const ALIAS_SCORE = 0.95;

/** Words that name the equipment -> free-exercise-db `equipment` value. */
const EQUIPMENT: Record<string, string> = {
  dumbbell: "dumbbell", barbell: "barbell", cable: "cable", machine: "machine", smith: "machine", kettlebell: "kettlebells", band: "bands", ball: "exercise ball",
};
/** Words that make it a different exercise when only one of the two names has them. */
const VARIANTS = new Set([
  "incline", "decline", "reverse", "single", "one", "alternating", "alternate", "front", "rear", "side", "lateral", "close", "wide", "narrow",
  "sumo", "romanian", "hammer", "goblet", "bulgarian", "split", "overhead", "assisted", "jump", "walking", "isometric", "stretch",
]);
const UNASKED_EQUIPMENT_PENALTY = 0.1;

const equipmentWords = (words: Set<string>) => [...words].filter((w) => EQUIPMENT[w]);

function similarity(given: Set<string>, entry: BankEntry): number {
  const words = new Set(normalizeName(entry.name).split(" "));
  const common = [...given].filter((w) => words.has(w)).length;
  if (!common) return 0;
  const different = [...given].filter((w) => !words.has(w)).concat([...words].filter((w) => !given.has(w)));
  if (different.some((w) => VARIANTS.has(w))) return 0;
  const asked = equipmentWords(given);
  const has = equipmentWords(words);
  if (asked.length) {
    const kinds = has.length ? has.map((w) => EQUIPMENT[w]) : entry.equipment ? [entry.equipment] : [];
    if (kinds.length && !asked.some((w) => kinds.includes(EQUIPMENT[w]))) return 0;
  }
  const dice = (2 * common) / (given.size + words.size);
  return !asked.length && has.length ? dice - UNASKED_EQUIPMENT_PENALTY : dice;
}

/** The best entry for a name, or null when nothing is close enough. Custom exercises match only exactly. */
export function matchExercise(name: string, bank: BankEntry[]): Match | null {
  const wanted = normalizeName(name);
  if (!wanted) return null;
  const exact = bank.filter((e) => normalizeName(e.name) === wanted).sort(byName)[0];
  if (exact) return { entry: exact, score: 1 };
  const dataset = bank.filter((e) => !e.id.startsWith(CUSTOM_PREFIX));
  const alias = ALIASES.get(wanted);
  const aliased = alias && dataset.find((e) => normalizeName(e.name) === alias);
  if (aliased) return { entry: aliased, score: ALIAS_SCORE };

  const words = new Set(wanted.split(" "));
  const [best] = dataset.map((entry) => ({ entry, score: similarity(words, entry) }))
    .filter((m) => m.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score || byName(a.entry, b.entry));
  return best ? { entry: best.entry, score: Math.min(0.99, Math.round(best.score * 100) / 100) } : null;
}

const byName = (a: BankEntry, b: BankEntry) => a.name.length - b.name.length || (a.id < b.id ? -1 : 1);
