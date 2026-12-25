import { DEFAULT_PLAYER_SETTINGS, type PlayerSettings } from "./player";

/**
 * The player's own settings live on this phone (localStorage). The rest length is the account
 * setting restDefaultSec and is merged in by the caller, so it is never stored here.
 */
const KEY = "trainme.player";
type Stored = Omit<PlayerSettings, "restSec">;

const int = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

export function parsePlayerSettings(raw: string | null): PlayerSettings {
  const d = DEFAULT_PLAYER_SETTINGS;
  let o: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) o = parsed as Record<string, unknown>;
  } catch { /* junk: defaults */ }
  return {
    ...d,
    getReadySec: int(o.getReadySec, 0, 30, d.getReadySec),
    supersetRestSec: int(o.supersetRestSec, 0, 120, d.supersetRestSec),
    autoEndTimed: bool(o.autoEndTimed, d.autoEndTimed),
    restEnabled: bool(o.restEnabled, d.restEnabled),
    warnAtTen: bool(o.warnAtTen, d.warnAtTen),
    haptics: bool(o.haptics, d.haptics),
  };
}

export function loadPlayerSettings(): PlayerSettings {
  try { return parsePlayerSettings(localStorage.getItem(KEY)); } catch { return { ...DEFAULT_PLAYER_SETTINGS }; }
}

export function savePlayerSettings(s: PlayerSettings): void {
  const { getReadySec, supersetRestSec, autoEndTimed, restEnabled, warnAtTen, haptics }: Stored = s;
  try { localStorage.setItem(KEY, JSON.stringify({ getReadySec, supersetRestSec, autoEndTimed, restEnabled, warnAtTen, haptics })); } catch { /* private mode */ }
}
