/**
 * Finds the exercise-bank entry meant by a workout's own exercise name ("DB Overhead Press").
 * A wrong match is worse than none (the importer then creates a custom exercise with the owner's
 * name), so a word of the given name is never ignored, and other equipment or another variant
 * (incline, reverse, seated, ...) never matches.
 */

export type BankEntry = { id: string; name: string; equipment: string | null };
/** same-name: equal after normalization. usual-name: listed in ALIASES. similar: close enough. */
export type MatchReason = "same-name" | "usual-name" | "similar";
export type Match = { entry: BankEntry; /** 0..1, 1 = the same name after normalization */ score: number; reason: MatchReason };

export const CUSTOM_PREFIX = "custom_";
export const MATCH_THRESHOLD = 0.75;

/** Spellings joined or replaced before splitting into words. */
const PHRASES: [RegExp, string][] = [
  [/\b(push|pull|chin|sit|step) ?ups?\b/g, "$1up"], [/\b(pull|push) ?downs?\b/g, "$1down"], [/\bdead ?lifts?\b/g, "deadlift"],
  [/\b(?:overhead|military) press(?:es)?\b/g, "shoulder press"], [/\bpec (?:deck|dec)\b/g, "butterfly"],
  [/\brdls?\b/g, "romanian deadlift"], [/\bhyperextensions?\b/g, "back extension"],
  [/\bsmith machine\b/g, "smith"], [/\bbody weight\b/g, "bodyweight"],
];
const WORDS: Record<string, string> = {
  db: "dumbbell", dbs: "dumbbell", bb: "barbell", kb: "kettlebell", leverage: "machine", military: "shoulder",
  triceps: "tricep", biceps: "bicep", abs: "ab", flye: "fly", flyes: "fly", flies: "fly", calves: "calf",
  alternating: "alternate", single: "one",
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

/** Everyday names whose dataset name is worded differently. Both sides are normalized before comparing. */
const ALIASES = new Map(([
  ["Lat Pulldown", "Wide-Grip Lat Pulldown"], ["Bench Press", "Barbell Bench Press - Medium Grip"],
  ["Barbell Bench Press", "Barbell Bench Press - Medium Grip"], ["Squat", "Barbell Squat"], ["Cable Row", "Seated Cable Rows"],
  ["Seated Row", "Seated Cable Rows"], ["Deadlift", "Barbell Deadlift"], ["Barbell RDL", "Romanian Deadlift"],
  ["Cable Curl", "Standing Biceps Cable Curl"], ["Dumbbell Curl", "Dumbbell Bicep Curl"], ["Alternating Dumbbell Curl", "Dumbbell Alternate Bicep Curl"],
  ["Lateral Raise", "Side Lateral Raise"], ["Dumbbell Lateral Raise", "Side Lateral Raise"], ["Seated Dumbbell Shoulder Press", "Seated Dumbbell Press"],
  ["Side Plank", "Side Bridge"], ["Hip Abduction", "Thigh Abductor"], ["Hip Abduction Machine", "Thigh Abductor"],
  ["Hip Adduction", "Thigh Adductor"], ["Hip Adduction Machine", "Thigh Adductor"],
  // Not "Calf Raise On A Dumbbell", which has the same words but means standing on one.
  ["Dumbbell Calf Raise", "Standing Dumbbell Calf Raise"],
] as const).map(([from, to]) => [normalizeName(from), normalizeName(to)]));
const ALIAS_SCORE = 0.95;

/** Words that name the equipment -> free-exercise-db `equipment` value. */
const EQUIPMENT: Record<string, string> = {
  dumbbell: "dumbbell", barbell: "barbell", cable: "cable", machine: "machine", smith: "machine", kettlebell: "kettlebells", band: "bands", ball: "exercise ball",
};
/** Words that make it a different exercise when only the library name has them. */
const VARIANTS = new Set([
  // position
  "incline", "decline", "seated", "standing", "lying", "hanging", "kneeling", "prone", "supine", "bent", "upright", "elevated", "floor", "inverted", "suspended",
  // equipment without its own `equipment` value, or that changes the exercise
  "smith", "bodyweight", "ez", "trx", "sled", "plate", "chain", "rope", "box", "chair", "weighted",
  // side, limb, grip width, direction
  "one", "alternate", "front", "rear", "side", "lateral", "close", "wide", "narrow", "high", "low", "behind", "overhead", "reverse", "pronated", "supinated",
  // kind of movement
  "sumo", "romanian", "stiff", "straight", "hammer", "goblet", "bulgarian", "split", "assisted", "jump", "walking", "isometric", "stretch", "dynamic", "plyo",
  "wrist", "finger", "crossover", "chin", "chinup", "pushup", "pullup", "preacher", "concentration", "spider", "drag", "zottman", "hack", "pistol", "sissy", "renegade",
]);
/** Words that only describe how the usual version is held or set up. */
const TRIVIAL = new Set(["grip", "medium", "attachment", "style", "version", "regular", "normal", "basic"]);
const EXTRA_WORD_PENALTY = 0.1;

type Prepared = { entry: BankEntry; words: Set<string> };

function similarity(given: Set<string>, { entry, words }: Prepared): number {
  const ownEquipment = [...words].filter((w) => EQUIPMENT[w]).map((w) => EQUIPMENT[w]);
  const equipment = ownEquipment.length ? ownEquipment : [entry.equipment];
  let common = 0;
  for (const word of given) {
    if (words.has(word)) common++;
    // "Leg Press Machine" is the machine called "Leg Press"; every other word of the owner's name counts.
    else if (VARIANTS.has(word) || !EQUIPMENT[word] || !equipment.includes(EQUIPMENT[word])) return 0;
  }
  if (!common) return 0;
  const extra = [...words].filter((w) => !given.has(w));
  if (extra.some((w) => VARIANTS.has(w))) return 0;
  const penalty = EXTRA_WORD_PENALTY * extra.filter((w) => !TRIVIAL.has(w)).length;
  return (2 * common) / (given.size + words.size) - penalty;
}

const spelling = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const byName = (a: BankEntry, b: BankEntry) => a.name.length - b.name.length || (a.id < b.id ? -1 : 1);

/**
 * Prepares the library once and returns the lookup: the best entry for a name, or null when nothing
 * is close enough. Custom exercises match only by the same name.
 */
export function createMatcher(bank: BankEntry[]): (name: string) => Match | null {
  const bySpelling = new Map<string, BankEntry>();
  const byNormalized = new Map<string, BankEntry>();
  const dataset: Prepared[] = [];
  const datasetByNormalized = new Map<string, BankEntry>();
  const keepFirst = (map: Map<string, BankEntry>, key: string, entry: BankEntry) => { if (!map.has(key)) map.set(key, entry); };
  for (const entry of bank.map(({ id, name, equipment }) => ({ id, name, equipment })).sort(byName)) {
    const name = normalizeName(entry.name);
    keepFirst(bySpelling, spelling(entry.name), entry);
    keepFirst(byNormalized, name, entry);
    if (entry.id.startsWith(CUSTOM_PREFIX)) continue;
    keepFirst(datasetByNormalized, name, entry);
    dataset.push({ entry, words: new Set(name.split(" ")) });
  }

  return (given) => {
    const wanted = normalizeName(given);
    if (!wanted) return null;
    const same = bySpelling.get(spelling(given));
    if (same) return { entry: same, score: 1, reason: "same-name" };
    // Before the normalized name: an everyday name means the usual exercise.
    const alias = ALIASES.get(wanted);
    const aliased = alias && datasetByNormalized.get(alias);
    if (aliased) return { entry: aliased, score: ALIAS_SCORE, reason: "usual-name" };
    const exact = byNormalized.get(wanted);
    if (exact) return { entry: exact, score: 1, reason: "same-name" };

    const words = new Set(wanted.split(" "));
    let best: { entry: BankEntry; score: number } | null = null;
    for (const candidate of dataset) { // shortest name first, so ties keep it
      const score = Math.round(similarity(words, candidate) * 100) / 100;
      if (score >= MATCH_THRESHOLD && score > (best?.score ?? 0)) best = { entry: candidate.entry, score };
    }
    return best && { entry: best.entry, score: Math.min(0.99, best.score), reason: "similar" };
  };
}

/** One lookup; use createMatcher for several names. */
export const matchExercise = (name: string, bank: BankEntry[]): Match | null => createMatcher(bank)(name);
