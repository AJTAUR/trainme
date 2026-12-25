import { describe, expect, it } from "vitest";
import { emphasize, headerPosition, stateLabel } from "./targetLine";

describe("emphasize: numbers of a target line stand out", () => {
  it("splits '10 reps with 30 lbs' into text and numbers", () => {
    expect(emphasize("10 reps with 30 lbs")).toEqual([
      { text: "10", strong: true }, { text: " reps with ", strong: false }, { text: "30", strong: true }, { text: " lbs", strong: false },
    ]);
  });
  it("keeps a time as one number and decimals together", () => {
    expect(emphasize("0:45")).toEqual([{ text: "0:45", strong: true }]);
    expect(emphasize("8 reps with 22.5 kg").filter((p) => p.strong).map((p) => p.text)).toEqual(["8", "22.5"]);
  });
  it("copes with no numbers", () => {
    expect(emphasize("Bodyweight")).toEqual([{ text: "Bodyweight", strong: false }]);
    expect(emphasize("")).toEqual([]);
  });
});

describe("header text", () => {
  const step = (o: object) => ({ round: 1, rounds: 1, roundSetIndex: 0, setsPerRound: 1, setIndex: 0, setCount: 1, ...o }) as never;
  it("names the state", () => {
    expect(stateLabel("idle", false)).toBe("Press start");
    expect(stateLabel("getReady", false)).toBe("Get ready");
    expect(stateLabel("work", false)).toBe("Work");
    expect(stateLabel("rest", false)).toBe("Rest");
    expect(stateLabel("done", false)).toBe("Done");
    expect(stateLabel("work", true)).toBe("Paused");
  });
  it("shows Set k/n, and round + set in a repeating section", () => {
    expect(headerPosition(step({ setIndex: 1, setCount: 3, roundSetIndex: 1, setsPerRound: 3 }))).toEqual({ round: null, set: "Set 2/3" });
    expect(headerPosition(step({ round: 2, rounds: 3, roundSetIndex: 0, setsPerRound: 2, setIndex: 2, setCount: 6 }))).toEqual({ round: "2/3", set: "Set 1/2" });
  });
});
