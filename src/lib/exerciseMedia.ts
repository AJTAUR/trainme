export const IMAGE_BASE = "https://raw.githubusercontent.com/yuhonas/free-exercise-db";

/** Pinned (commit SHA, never a branch) image URLs for exercise image paths. */
export function imageUrls(paths: string[], sha: string): string[] {
  return paths.map((p) => `${IMAGE_BASE}/${sha}/exercises/${p}`);
}
