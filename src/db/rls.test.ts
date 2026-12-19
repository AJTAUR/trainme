// @vitest-environment node
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "./schema";
import { users } from "./schema";
import { createTestDb } from "./testDb";
import type { Db } from "./client";

/** Every table declared in schema.ts. */
const schemaTableConfigs = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => v instanceof PgTable)
  .map((t) => getTableConfig(t));
const schemaTables = schemaTableConfigs.map((c) => c.name).sort();

async function publicTables(db: Db): Promise<{ name: string; rls: boolean }[]> {
  const res = await db.execute(sql`
    select c.relname as name, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
    order by c.relname`);
  const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as { name: string; rls: boolean }[];
  return rows;
}

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 20000);

describe("row level security (Supabase Data API sees nothing)", () => {
  it("knows the app's tables", () => {
    expect(schemaTables).toEqual(expect.arrayContaining([
      "users", "settings", "exercise_bank", "workout_templates", "workout_template_items",
      "schedule_versions", "schedule_overrides", "sessions", "session_exercises", "session_sets",
      "push_subscriptions", "login_attempts", "push_jobs",
    ]));
  });

  it("every table in schema.ts declares .enableRLS() (so drizzle-kit never generates a DISABLE)", () => {
    expect(schemaTableConfigs.filter((c) => !c.enableRLS).map((c) => c.name)).toEqual([]);
  });

  it("enables RLS on every public table after the migrations", async () => {
    const rows = await publicTables(db);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !r.rls).map((r) => r.name)).toEqual([]);
  });

  it("every table in schema.ts exists with RLS on (a new table without .enableRLS() fails here)", async () => {
    const withRls = (await publicTables(db)).filter((r) => r.rls).map((r) => r.name).sort();
    expect(withRls).toEqual(schemaTables);
  });

  it("app queries still work as the table owner (owner bypasses RLS)", async () => {
    await db.insert(users).values({ email: "rls@example.com", passwordHash: "x" });
    const rows = await db.select().from(users);
    expect(rows.map((r) => r.email)).toContain("rls@example.com");
  });

  it("allows exactly one user (single-owner unique index)", async () => {
    const odb = await createTestDb();
    await odb.insert(users).values({ email: "one@example.com", passwordHash: "x" });
    const err = await odb.insert(users).values({ email: "two@example.com", passwordHash: "x" }).then(() => null, (e: unknown) => e);
    const code = (err as { code?: string; cause?: { code?: string } } | null);
    expect(code?.code ?? code?.cause?.code).toBe("23505");
  });

  it("revokes table grants from anon/authenticated when those roles exist (Supabase)", async () => {
    const client = new PGlite();
    // What Supabase does: these roles exist and get every new public table by default.
    await client.exec(`
      create role anon nologin; create role authenticated nologin;
      grant usage on schema public to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;`);
    const sdb = drizzle(client, { schema });
    await migrate(sdb, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
    const res = await client.query<{ n: number }>(`
      select count(*)::int as n from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated')`);
    expect(res.rows[0].n).toBe(0);
    // Defense in depth: future tables/sequences/functions no longer get granted to them by default.
    const acl = await client.query<{ n: number }>(`
      select count(*)::int as n from pg_default_acl
      where defaclacl::text like '%anon=%' or defaclacl::text like '%authenticated=%'`);
    expect(acl.rows[0].n).toBe(0);
    await client.close();
  }, 20000);
});
