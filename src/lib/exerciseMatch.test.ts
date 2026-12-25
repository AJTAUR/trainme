import { describe, expect, it } from "vitest";
import { matchExercise, normalizeName, type BankEntry } from "./exerciseMatch";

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
    const bank = [e("b", "Test Row Tall"), e("a", "Test Row Long"), e("c", "Test Row Extended")];
    expect(id("Test Row", bank)).toBe("a");
    expect(id("Test Row", [...bank].reverse())).toBe("a");
  });
});
