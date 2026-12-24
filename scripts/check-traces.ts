/**
 * After `next build`: every server chunk a route or page loads must exist and be listed in that
 * route's .nft.json trace, because Vercel packages only traced files. `next start` cannot catch a
 * gap (all files are on disk locally), but on Vercel the route answers 500 with ChunkLoadError.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Chunks named in Turbopack output: R.c("server/chunks/...") in entries, lazy a.l(...) lists in chunks, and the runtime. */
export function chunkReferences(source: string): string[] {
  const found = [...source.matchAll(/(["'`])(server\/chunks\/[^"'`\n]+?\.js)\1/g)].map((m) => m[2]);
  const runtime = [...source.matchAll(/require\(["'](?:\.\.\/)+(chunks\/[^"'\n]+?\.js)["']\)/g)].map((m) => `server/${m[1]}`);
  return [...new Set([...found, ...runtime])];
}

export type TraceReport = { entries: number; references: number; problems: string[] };

/** nextDir is the .next folder; all reported paths are relative to it. */
export function checkTraces(nextDir: string): TraceReport {
  const report: TraceReport = { entries: 0, references: 0, problems: [] };
  const { problems } = report;
  const at = (file: string) => path.join(nextDir, file);
  const appDir = at("server/app");
  const entries = existsSync(appDir)
    ? readdirSync(appDir, { recursive: true, encoding: "utf8" })
      .map((f) => path.posix.join("server/app", f.split(path.sep).join("/")))
      .filter((f) => /\/(route|page)\.js$/.test(f)).sort()
    : [];
  if (entries.length === 0) {
    problems.push(`no routes found in ${appDir}: run next build first`);
    return report;
  }

  for (const entry of entries) {
    report.entries++;
    const direct = chunkReferences(readFileSync(at(entry), "utf8"));
    if (direct.length === 0) {
      problems.push(`${entry}: no chunk references found (has the build output format changed?)`);
      continue;
    }
    if (!existsSync(at(`${entry}.nft.json`))) {
      problems.push(`${entry}: has no .nft.json trace`);
      continue;
    }
    const { files } = JSON.parse(readFileSync(at(`${entry}.nft.json`), "utf8")) as { files: string[] };
    const traced = new Set(files.map((f) => path.posix.join(path.posix.dirname(entry), f)));
    // A Set visits items added while iterating, so this follows chunks that load further chunks.
    const chunks = new Set(direct);
    for (const chunk of chunks) {
      report.references++;
      if (!existsSync(at(chunk))) {
        problems.push(`${entry}: ${chunk} does not exist`);
        continue;
      }
      if (!traced.has(chunk)) problems.push(`${entry}: ${chunk} is not in its trace (Vercel would not package it)`);
      for (const next of chunkReferences(readFileSync(at(chunk), "utf8"))) chunks.add(next);
    }
  }

  // Edge middleware has no trace; its files are listed in the manifest.
  const manifest = at("server/middleware-manifest.json");
  if (existsSync(manifest)) {
    const { middleware = {} } = JSON.parse(readFileSync(manifest, "utf8")) as { middleware?: Record<string, { files: string[] }> };
    for (const [route, { files }] of Object.entries(middleware)) {
      for (const file of files) if (!existsSync(at(file))) problems.push(`middleware ${route}: ${file} does not exist`);
    }
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { entries, references, problems } = checkTraces(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.next"));
  for (const p of problems) console.error(`MISSING ${p}`);
  console.log(`check:traces: ${entries} routes and pages, ${references} chunk references, ${problems.length} problems`);
  if (problems.length > 0) process.exit(1);
}
