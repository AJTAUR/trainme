import { describe, expect, it } from "vitest";
import { createMatcher, matchExercise, normalizeName, type BankEntry } from "./exerciseMatch";

const e = (id: string, name: string, equipment: string | null = null): BankEntry => ({ id, name, equipment });
const BANK: BankEntry[] = [
  e("Leg_Press", "Leg Press", "machine"), e("Leverage_Chest_Press", "Leverage Chest Press", "machine"),
  e("Shoulder_Press", "Machine Shoulder (Military) Press", "machine"), e("DB_Shoulder", "Dumbbell Shoulder Press", "dumbbell"),
  e("Pushups", "Pushups", "body only"), e("Crunches", "Crunches", "body only"), e("Incline_DB", "Incline Dumbbell Press", "dumbbell"),
  e("DB_Bench", "Dumbbell Bench Press", "dumbbell"), e("BB_Squat", "Barbell Squat", "barbell"), e("DB_Lunges", "Dumbbell Lunges", "dumbbell"),
  e("RDL", "Romanian Deadlift", "barbell"), e("Butterfly", "Butterfly", "machine"), e("Wide_Pulldown", "Wide-Grip Lat Pulldown", "cable"),
  e("Lying_Curl", "Lying Leg Curls", "machine"), e("Cable_Curl", "Cable Hammer Curls - Rope Attachment", "cable"),
  e("custom_press-machine", "Press Machine"),
];
const id = (given: string, bank = BANK) => matchExercise(given, bank)?.entry.id ?? null;

describe("normalizeName", () => {
  it.each([
    ["Push-Ups", "pushup"], ["DB Bench Presses", "dumbbell bench press"], ["  Crunches!! ", "crunch"],
    ["Triceps Push-Down", "tricep pushdown"], ["Élevé Raise", "eleve raise"], ["Chest Flyes", "chest fly"],
  ])("%s -> %s", (given, out) => expect(normalizeName(given)).toBe(out));
});

describe("matchExercise", () => {
  it("exact after normalization scores 1", () => {
    expect(matchExercise("push ups", BANK)).toMatchObject({ entry: { id: "Pushups" }, score: 1 });
    expect(id("press machine")).toBe("custom_press-machine");
  });
  it("word order, abbreviations and synonyms", () => {
    expect(id("Chest Press Machine")).toBe("Leverage_Chest_Press");
    expect(id("Shoulder Press Machine")).toBe("Shoulder_Press");
    expect(id("DB Overhead Press")).toBe("DB_Shoulder");
    expect(id("Pec Deck")).toBe("Butterfly");
    expect(id("Lat Pulldown")).toBe("Wide_Pulldown");
    expect(id("Barbell RDL")).toBe("RDL");
  });
  it("one extra word still matches, with the score below 1", () => {
    const m = matchExercise("Leg Press Machine", BANK)!;
    expect(m.entry.id).toBe("Leg_Press");
    expect(m.score).toBeGreaterThanOrEqual(0.75);
    expect(m.score).toBeLessThan(1);
  });
  it.each([
    "Dumbbell Squat", // other equipment than the only squat
    "Reverse Crunch", "Dumbbell Reverse Lunge", "Incline Leg Press", // another variant
    "Test Wobble Board Reach", "Press", "", "!!!",
  ])("no wrong guess for %j", (given) => expect(id(given)).toBeNull());
  it("custom exercises only match exactly, never as a near miss", () => {
    expect(id("Press Machine Two", [e("custom_press-machine", "Press Machine")])).toBeNull();
  });
  it("is stable: ties go to the shorter name, then the id", () => {
    const bank = [e("b", "Test Slow Row Tall"), e("a", "Test Slow Row Long"), e("c", "Test Slow Row Extended")];
    expect(id("Test Slow Row", bank)).toBe("a");
    expect(id("Test Slow Row", [...bank].reverse())).toBe("a");
  });
});

/** Real library names, only the entries that used to be picked wrongly or should be picked. */
const LIBRARY: BankEntry[] = [
  ["Cable Wrist Curl", "cable"], ["Standing Biceps Cable Curl", "cable"], ["Smith Machine Leg Press", "machine"], ["Leg Press", "machine"],
  ["Crossover Reverse Lunge", null], ["Overhead Stretch", null], ["Bodyweight Squat", "body only"], ["Barbell Squat", "barbell"],
  ["Standing Military Press", "barbell"], ["Barbell Shoulder Press", "barbell"], ["Chin To Chest Stretch", null], ["Dynamic Chest Stretch", null],
  ["Push Up to Side Plank", "body only"], ["Side Bridge", "body only"], ["Leverage Iso Row", "machine"], ["Seated Dumbbell Press", "dumbbell"],
  ["Dumbbell Shoulder Press", "dumbbell"], ["Dumbbell Alternate Bicep Curl", "dumbbell"], ["Face Pull", "cable"], ["Triceps Pushdown", "cable"],
  ["Side Lateral Raise", "dumbbell"], ["Hanging Leg Raise", "body only"], ["Flat Bench Lying Leg Raise", "body only"], ["Thigh Abductor", "machine"],
  ["Calf Raise On A Dumbbell", "dumbbell"], ["Standing Dumbbell Calf Raise", "dumbbell"], ["Standing Elevated Quad Stretch", "other"], ["Quad Stretch", "other"],
  ["Wide-Grip Lat Pulldown", "cable"], ["Lying Dumbbell Tricep Extension", "dumbbell"], ["Dumbbell Tricep Extension -Pronated Grip", "dumbbell"],
  ["Pushups", "body only"], ["Cat Stretch", null], ["Child's Pose", null], ["Machine Bench Press", "machine"], ["Smith Machine Bench Press", "machine"],
].map(([name, equipment]) => e(name!, name!, equipment));

describe("names from real workouts", () => {
  it.each([
    ["Cable Curl", "Standing Biceps Cable Curl"], ["Machine Leg Press", "Leg Press"], ["Squat", "Barbell Squat"], ["Side Plank", "Side Bridge"],
    ["Seated Dumbbell Overhead Press", "Seated Dumbbell Press"], ["Alternating Dumbbell Curl", "Dumbbell Alternate Bicep Curl"],
    ["Cable Face Pull", "Face Pull"], ["Cable Tricep Pushdown", "Triceps Pushdown"], ["Dumbbell Lateral Raise", "Side Lateral Raise"],
    ["Hip Abduction Machine", "Thigh Abductor"], ["Dumbbell Calf Raise", "Standing Dumbbell Calf Raise"], ["Wide Lat Pulldown", "Wide-Grip Lat Pulldown"],
    ["Childs Pose", "Child's Pose"], ["Machine Bench Press", "Machine Bench Press"], ["Smith Bench Press", "Smith Machine Bench Press"], ["Bodyweight Squat", "Bodyweight Squat"],
  ])("%s -> %s", (given, wanted) => expect(id(given, LIBRARY)).toBe(wanted));

  it.each([
    "Bodyweight Reverse Lunge", "Overhead To Floor Stretch", "Shoulder Press", "Chest Stretch", "Leg Raise", "Pec Stretch", "Cat Cow",
    "Cable Hamstring Curl", "Standing Quad Stretch", "Dumbbell Tricep Extension", "Machine Row", "Bodyweight Push Up", "Smith Machine Row",
  ])("%s has no confident match", (given) => expect(id(given, LIBRARY)).toBeNull());

  it("says how the entry was found; only the same name scores 1", () => {
    const found = (given: string) => { const m = matchExercise(given, LIBRARY)!; return [m.reason, m.score]; };
    expect(found("side bridges")).toEqual(["same-name", 1]);
    expect(found("Squat")).toEqual(["usual-name", 0.95]);
    expect(found("Cable Face Pull")).toEqual(["similar", 0.8]);
  });

  it("an extra word in the library name lowers the score; a grip or attachment does not", () => {
    const score = (name: string) => matchExercise("Test Slow Row", [e("x", name)])?.score;
    expect(score("Test Slow Row Long")).toBeLessThan(score("Test Slow Row Grip")!);
  });

  it("prefers the closest entry, not the first good enough one", () => {
    expect(id("Dumbbell Hammer Curl", [e("Preacher", "Preacher Hammer Dumbbell Curl", "dumbbell"), e("Hammer", "Hammer Curls", "dumbbell")])).toBe("Hammer");
  });

  it("the very same spelling wins over the usual meaning (the owner's own \"Squat\")", () => {
    expect(id("squat", [...LIBRARY, e("custom_squat", "Squat")])).toBe("custom_squat");
  });

  it("the library is read once for any number of names", () => {
    let reads = 0;
    const entry = { id: "a", get name() { reads++; return "Test Row"; }, equipment: null };
    const match = createMatcher([entry]);
    const before = reads;
    for (let i = 0; i < 50; i++) match(`Another Name ${i}`);
    expect(reads).toBe(before);
  });
});
