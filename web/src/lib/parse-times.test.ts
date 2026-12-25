import { describe, expect, it } from "vitest";
import { matchDriver, parseTimes } from "./parse-times";

describe("parseTimes", () => {
  it("reads one driver per line in the usual formats", () => {
    expect(
      parseTimes("JAVIER 38.512\n1. Juan Campos  0:38,512\nGIORGIO; 1:02.330\n\n12 NICO\t39.1 s")
    ).toEqual([
      { name: "JAVIER", time: 38.512 },
      { name: "Juan Campos", time: 38.512 },
      { name: "GIORGIO", time: 62.33 },
      { name: "NICO", time: 39.1 },
    ]);
  });

  it("keeps lines without a time so the admin can see them", () => {
    expect(parseTimes("JAVIER")).toEqual([{ name: "JAVIER", time: null }]);
  });
});

describe("matchDriver", () => {
  const drivers = [{ alias: "JUAN CAMPOS" }, { alias: "MATÍAS" }];
  it("ignores accents and case, and never guesses", () => {
    expect(matchDriver("matias", drivers)?.alias).toBe("MATÍAS");
    expect(matchDriver("JUAN", drivers)).toBeNull();
  });
});
