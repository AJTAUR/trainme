/**
 * Route -> app chrome. The ONE place that decides which routes are full-screen
 * ScreenFrame routes (no tab bar) and which are tab screens (floating tab bar).
 */

/** Paths that are exactly a frame route. */
const FRAME_EXACT = ["/login", "/setup", "/play", "/workout", "/templates"];
/** Paths whose children are frame routes (`/workouts/<id>` preview, `/templates/<id>`, ...). `/workouts` itself is a tab. */
const FRAME_PREFIXES = ["/play/", "/workouts/", "/templates/", "/workout/", "/setup/", "/login/"];

export function isFrameRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return FRAME_EXACT.includes(p) || FRAME_PREFIXES.some((x) => p.startsWith(x));
}

export type Chrome = { tabBar: boolean };

export function chromeFor(pathname: string | null): Chrome {
  return { tabBar: !isFrameRoute(pathname) };
}

export type TabDef = { href: string; label: string; icon: "today" | "workouts" | "progress" | "library" };

export const TABS: readonly TabDef[] = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/workouts", label: "Workouts", icon: "workouts" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/library", label: "Library", icon: "library" },
];

export function activeTab(pathname: string | null): string | null {
  if (!pathname) return null;
  for (const t of TABS) {
    if (t.href === "/" ? pathname === "/" : pathname === t.href || pathname.startsWith(`${t.href}/`)) return t.href;
  }
  return null;
}
