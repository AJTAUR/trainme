import type { Template } from "@/lib/templates";
import type { ExerciseInfo, ExerciseLookup } from "./session";

/**
 * Last good copies kept on this phone so a workout can be started with no signal.
 * localStorage is best effort: any read/write failure behaves like an empty cache.
 */
export const TEMPLATES_KEY = "trainme.templates";
export const EXERCISES_KEY = "trainme.exerciseLookup";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota or private mode */ }
}

export function readCachedTemplates(): Template[] | null {
  const t = read<unknown>(TEMPLATES_KEY);
  return Array.isArray(t) ? (t as Template[]) : null;
}

export function writeCachedTemplates(templates: Template[]) {
  write(TEMPLATES_KEY, templates);
}

/** Exercise names/media seen so far, by id (merged, so it never forgets an exercise). */
export function readCachedExercises(ids: string[]): ExerciseLookup {
  const all = read<Record<string, ExerciseInfo>>(EXERCISES_KEY) ?? {};
  return Object.fromEntries(ids.filter((id) => all[id]).map((id) => [id, all[id]]));
}

export function cacheExercises(lookup: ExerciseLookup) {
  const all = read<Record<string, ExerciseInfo>>(EXERCISES_KEY) ?? {};
  for (const [id, e] of Object.entries(lookup)) if (e) all[id] = e;
  write(EXERCISES_KEY, all);
}
