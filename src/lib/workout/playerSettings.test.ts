import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLAYER_SETTINGS } from "./player";
import { loadPlayerSettings, parsePlayerSettings, savePlayerSettings } from "./playerSettings";

beforeEach(() => localStorage.clear());

describe("player settings stored on this phone", () => {
  it("falls back to the defaults for nothing, junk or wrong types", () => {
    expect(loadPlayerSettings()).toEqual(DEFAULT_PLAYER_SETTINGS);
    expect(parsePlayerSettings("not json")).toEqual(DEFAULT_PLAYER_SETTINGS);
    expect(parsePlayerSettings(JSON.stringify({ getReadySec: "7", haptics: "yes", warnAtTen: 1 }))).toEqual(DEFAULT_PLAYER_SETTINGS);
  });
  it("keeps valid values and clamps the numbers", () => {
    const s = parsePlayerSettings(JSON.stringify({ getReadySec: 99, supersetRestSec: -4, warnAtTen: false, autoEndTimed: false, haptics: false, restEnabled: false }));
    expect(s).toMatchObject({ getReadySec: 30, supersetRestSec: 0, warnAtTen: false, autoEndTimed: false, haptics: false, restEnabled: false });
  });
  it("round-trips through savePlayerSettings and never saves the rest seconds (that is the account setting)", () => {
    savePlayerSettings({ ...DEFAULT_PLAYER_SETTINGS, getReadySec: 8, restSec: 999 });
    expect(loadPlayerSettings()).toMatchObject({ getReadySec: 8 });
    expect(JSON.parse(localStorage.getItem("trainme.player")!)).not.toHaveProperty("restSec");
  });
  it("survives a storage that throws", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    expect(loadPlayerSettings()).toEqual(DEFAULT_PLAYER_SETTINGS);
    spy.mockRestore();
  });
});
