// @vitest-environment node
import { describe, expect, it } from "vitest";
import { dbTarget } from "./dbTarget";

const NEON = "postgres://owner:s3cr3t-pa55@ep-cool-name-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";

describe("dbTarget (which database a write script is about to change)", () => {
  it("names the Neon host only, never the user or password", () => {
    const t = dbTarget({ DATABASE_URL: NEON }, []);
    expect(t).toEqual({ ok: true, label: "database host ep-cool-name-123456.us-east-2.aws.neon.tech (driver: neon-http)" });
    expect(JSON.stringify(t)).not.toMatch(/s3cr3t|owner/);
  });

  it("names a Supabase pooler host and the postgres-js driver, never the user or password", () => {
    const url = "postgresql://postgres.abcdefgh:s3cr3t-pa55@aws-0-eu-central-1.pooler.supabase.com:6543/postgres";
    const t = dbTarget({ DATABASE_URL: url }, []);
    expect(t).toEqual({ ok: true, label: "database host aws-0-eu-central-1.pooler.supabase.com (driver: postgres-js)" });
    expect(JSON.stringify(t)).not.toMatch(/s3cr3t|abcdefgh/);
  });

  it("uses POSTGRES_URL when DATABASE_URL is not set", () => {
    const url = "postgres://postgres.abcdefgh:s3cr3t-pa55@aws-0-us-east-1.pooler.supabase.com:6543/postgres?supa=base-pooler.x";
    expect(dbTarget({ POSTGRES_URL: url }, [])).toEqual({ ok: true, label: "database host aws-0-us-east-1.pooler.supabase.com (driver: postgres-js)" });
  });

  it("refuses when TRAINME_DB_DRIVER=pglite is set without --local (the local dev database trap)", () => {
    const t = dbTarget({ TRAINME_DB_DRIVER: "pglite", TRAINME_PGLITE_DIR: ".pglite", DATABASE_URL: NEON }, []);
    expect(t.ok).toBe(false);
    if (!t.ok) {
      expect(t.message).toMatch(/TRAINME_DB_DRIVER=pglite/);
      expect(t.message).toMatch(/fresh terminal/);
      expect(t.message).toMatch(/--local/);
      expect(t.message).not.toMatch(/s3cr3t/);
    }
  });

  it("allows the local database on purpose with --local", () => {
    expect(dbTarget({ TRAINME_DB_DRIVER: "pglite", TRAINME_PGLITE_DIR: ".pglite" }, ["--local"]))
      .toEqual({ ok: true, label: "LOCAL PGlite database in .pglite" });
  });

  it("refuses --local when the local driver is not set (it would write Neon)", () => {
    expect(dbTarget({ DATABASE_URL: NEON }, ["--local"]).ok).toBe(false);
  });

  it("fails clearly without DATABASE_URL or with an unparsable one, without echoing it", () => {
    expect(dbTarget({}, [])).toEqual({ ok: false, message: expect.stringMatching(/DATABASE_URL is not set/) });
    const bad = dbTarget({ DATABASE_URL: "not a url with password hunter2" }, []);
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).not.toMatch(/hunter2/);
  });
});
