import { describe, expect, it } from "vitest";
import { mixColor, sdToRamp } from "./BodyMap";

describe("sdToRamp", () => {
  it("puts expected in the middle and ±2.5 SD at the ends", () => {
    expect(sdToRamp(100, 10)).toBe(0.5);
    expect(sdToRamp(110, 10)).toBeCloseTo(0.7);
    expect(sdToRamp(125, 10)).toBe(1);
    expect(sdToRamp(60, 10)).toBe(0);
  });
});

describe("mixColor", () => {
  it("is pale for neither, blue for lean, orange for fat and dark brown for both", () => {
    expect(mixColor(0, 0)).toBe("#f4f1ea");
    expect(mixColor(1, 0)).toBe("#1f6fd1");
    expect(mixColor(0, 1)).toBe("#ef8a2c");
    expect(mixColor(1, 1)).toBe("#3a2a1f");
  });
});
