const KEY = "trainme.favorites";

export function loadFavorites(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

export const isFavorite = (id: string) => loadFavorites().includes(id);

/** Flips the heart; returns whether the exercise is a favorite now. */
export function toggleFavorite(id: string): boolean {
  const list = loadFavorites();
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next.includes(id);
}
