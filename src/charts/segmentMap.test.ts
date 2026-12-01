import { describe, expect, it } from "vitest";
import { leanFatColor, pctToRamp } from "./BodyMap";

describe("leanFatColor", () => {
  it("is white at the low ends, each colour alone, and both mixed darker", () => {
    expect(leanFatColor(0, 0)).toBe("#ffffff");
    expect(leanFatColor(1, 0)).toBe("#64acbe");
    expect(leanFatColor(0, 1)).toBe("#c85a5a");
    expect(leanFatColor(1, 1)).toBe("#4e3d43");
  });
  it("maps 70–130% of expected onto 0–1", () => {
    expect(pctToRamp(60)).toBe(0);
    expect(pctToRamp(100)).toBe(0.5);
    expect(pctToRamp(150)).toBe(1);
  });
});
