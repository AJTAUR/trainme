const BASE = "https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db";

/** Pinned (commit SHA, never a branch) jsDelivr URLs for exercise image paths. */
export function imageUrls(paths: string[], sha: string): string[] {
  return paths.map((p) => `${BASE}@${sha}/exercises/${p}`);
}
