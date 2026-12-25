// @vitest-environment node
import { drizzle } from "drizzle-orm/pglite";
import type { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestDb } from "@/db/testDb";
import { TemplateValidationError, createTemplate, getTemplate, parseTemplateInput, updateTemplate } from "./templates";

let db: Db;
let log: string[];
beforeEach(async () => {
  const { $client } = (await createTestDb()) as unknown as { $client: PGlite };
  log = [];
  db = drizzle($client, { schema, logger: { logQuery: (q) => { log.push(q); } } }) as unknown as Db;
  await db.insert(schema.exerciseBank).values([{ id: "row", name: "Row" }]);
});
const sections = (sets: object[], extra: object = {}) => ({ name: "Test Day", sections: [{ name: "Main", repeats: 2, items: [{ exerciseId: "row", sets, ...extra }] }] });

describe("updateTemplate in a transaction", () => {
  it("takes the write lock first and locks the template row", async () => {
    const { id } = await createTemplate(db, sections([{ reps: 5 }]));
    log.length = 0;
    await updateTemplate(db, id, sections([{ reps: 6 }]));
    const queries = log.filter((q) => !/^(begin|commit)/i.test(q));
    expect(queries[0]).toContain("pg_advisory_xact_lock");
    expect(queries.some((q) => /from "workout_templates".* for update$/.test(q))).toBe(true);
  });

  it("two saves at once leave the items of exactly one of them", async () => {
    const { id } = await createTemplate(db, sections([{ reps: 5 }]));
    await Promise.all([6, 7].map((reps) => updateTemplate(db, id, sections([{ reps }]))));
    expect((await getTemplate(db, id))!.items).toHaveLength(1);
  });

  it("a failure in the middle keeps the old template", async () => {
    const before = await createTemplate(db, sections([{ reps: 5 }]));
    await db.execute(sql.raw("alter table workout_template_items add constraint test_max check (target_reps < 50)"));
    await expect(updateTemplate(db, before.id, { ...sections([{ reps: 60 }]), name: "Renamed" })).rejects.toThrow();
    expect(await getTemplate(db, before.id)).toEqual(before);
  });
});

describe("text and weights", () => {
  it.each<[string, object]>([
    ["name", { ...sections([{ reps: 5 }]), name: "Te\u0000st" }], ["notes", { ...sections([{ reps: 5 }]), notes: "a\u0000" }],
    ["section name", { name: "T", sections: [{ name: "a\u0000b", items: [{ exerciseId: "row", sets: [{ reps: 5 }] }] }] }],
    ["item note", sections([{ reps: 5 }], { note: "\u0000x" })], ["exercise id", sections([{ reps: 5 }], { exerciseId: "row\u0000" })],
    ["flat exercise id", { name: "T", items: [{ exerciseId: "\u0000", trackingType: "timed", sets: 1, durationSec: 5, unit: "lb" }] }],
  ])("rejects a NUL character in the %s", (_n, input) => {
    expect(() => parseTemplateInput(input)).toThrow(TemplateValidationError);
  });

  it("weights in per-set targets are rounded to 2 decimals like the target weight column", async () => {
    const sets = [{ reps: 5, weight: 20.126, unit: "kg" }, { reps: 5, weight: 1.005, unit: "kg" }, { reps: 5, weight: 1e-7, unit: "kg" }];
    const t = await createTemplate(db, sections(sets));
    expect(t.sections[0].items[0].sets.map((s) => s.weight)).toEqual([20.13, 1.01, 0]);
    expect(t.items[0].weight).toBe(20.13);
    // Saving what was read, or the same too-precise flat target, keeps the per-set detail.
    expect(await updateTemplate(db, t.id, { name: t.name, items: [{ ...t.items[0], weight: 20.126 }] })).toEqual(t);
  });

  it("sets that are the same after rounding are one shared target", () => {
    const [item] = parseTemplateInput(sections([{ reps: 5, weight: 10.001, unit: "kg" }, { reps: 5, weight: 10, unit: "kg" }])).items;
    expect(item).toMatchObject({ sets: 2, weight: 10 });
    expect(item.setsDetail).toBeUndefined();
  });
});
