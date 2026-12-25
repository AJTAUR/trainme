// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkTraces, chunkReferences } from "./check-traces";

const RUNTIME = "server/chunks/[turbopack]_runtime.js";
const A = "server/chunks/[root-of-the-server]__0a-b._.js";
const LAZY = "server/chunks/src_db_pgliteDriver_ts_1._.js";
const ENTRY = `var R=require("../../../chunks/[turbopack]_runtime.js")("server/app/api/login/route.js")\nR.c("${A}")\nR.m(1)\nmodule.exports=R.m(1).exports\n`;

describe("chunkReferences", () => {
  it("finds eager R.c() chunks and the runtime, server and ssr", () => {
    expect(chunkReferences(ENTRY)).toEqual([A, RUNTIME]);
    expect(chunkReferences('require("../chunks/ssr/[turbopack]_runtime.js")("server/app/page.js")\nR.c("server/chunks/ssr/x.js")'))
      .toEqual(["server/chunks/ssr/x.js", "server/chunks/ssr/[turbopack]_runtime.js"]);
  });
  it("finds lazily loaded chunks in minified code, once each", () => {
    expect(chunkReferences(`a.v(b=>Promise.all(["${A}","${LAZY}"].map(b=>a.l(b))));a.l('${LAZY}')`)).toEqual([A, LAZY]);
  });
  it("ignores source maps and other strings", () => {
    expect(chunkReferences('"server/chunks/x.js.map";"server/app/page.js"')).toEqual([]);
  });
});

describe("checkTraces", () => {
  let dir: string;
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const trace = (...chunks: string[]) =>
    write("server/app/api/login/route.js.nft.json", JSON.stringify({ files: chunks.map((c) => path.posix.relative("server/app/api/login", c)) }));
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "trainme-traces-"));
    write("server/app/api/login/route.js", ENTRY);
    write(RUNTIME, "");
    write(A, `a.l("${LAZY}")`);
    write(LAZY, "");
    write("server/middleware-manifest.json", JSON.stringify({ middleware: { "/": { files: ["server/edge/chunks/m.js"] } } }));
    write("server/edge/chunks/m.js", "");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("passes when every chunk exists and is traced", () => {
    trace(RUNTIME, A, LAZY);
    expect(checkTraces(dir)).toEqual({ entries: 1, references: 3, problems: [] });
  });
  it("names the route and an eager chunk missing from the trace", () => {
    trace(RUNTIME, LAZY);
    expect(checkTraces(dir).problems).toEqual([`server/app/api/login/route.js: ${A} is not in its trace (Vercel would not package it)`]);
  });
  it("also follows chunks loaded by other chunks", () => {
    trace(RUNTIME, A);
    expect(checkTraces(dir).problems).toEqual([expect.stringContaining(`${LAZY} is not in its trace`)]);
  });
  it("reports a chunk that does not exist, a missing trace, and a missing edge file", () => {
    trace(RUNTIME, A, LAZY);
    rmSync(path.join(dir, LAZY));
    rmSync(path.join(dir, "server/edge/chunks/m.js"));
    expect(checkTraces(dir).problems).toEqual([
      expect.stringContaining(`${LAZY} does not exist`),
      expect.stringContaining("server/edge/chunks/m.js does not exist"),
    ]);
    rmSync(path.join(dir, "server/app/api/login/route.js.nft.json"));
    expect(checkTraces(dir).problems[0]).toMatch(/api\/login\/route\.js: has no \.nft\.json trace/);
  });
  it("fails when there is no build or the output format is no longer understood", () => {
    trace(RUNTIME);
    write("server/app/api/login/route.js", "module.exports={}");
    expect(checkTraces(dir).problems).toEqual([expect.stringContaining("no chunk references")]);
    rmSync(path.join(dir, "server/app"), { recursive: true });
    expect(checkTraces(dir).problems).toEqual([expect.stringContaining("run next build first")]);
  });
  it("reports files a route reads at runtime that are missing from its trace", () => {
    trace(RUNTIME, A, LAZY);
    const needs = { "server/app/api/login/route.js": ["drizzle/meta/_journal.json"], "server/app/api/gone/route.js": ["x"] };
    expect(checkTraces(dir, needs).problems).toEqual([
      "server/app/api/login/route.js: drizzle/meta/_journal.json is not in its trace (Vercel would not package it)",
      "server/app/api/gone/route.js: has no .nft.json trace",
    ]);
    write("server/app/api/login/route.js.nft.json", JSON.stringify({
      files: [RUNTIME, A, LAZY, "../drizzle/meta/_journal.json"].map((c) => path.posix.relative("server/app/api/login", c)),
    }));
    expect(checkTraces(dir, { "server/app/api/login/route.js": ["drizzle/meta/_journal.json"] }).problems).toEqual([]);
  });
});
