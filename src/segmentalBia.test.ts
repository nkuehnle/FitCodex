import { describe, expect, it } from "vitest";
import { expectedSegments, powell, segmentalValues } from "./segmentalBia";

// Fenland derivation sample means (Powell et al. 2020, Table 1): at the mean inputs the equations
// give about the mean DXA lean and fat mass.
describe("powell", () => {
  it("reproduces the study's mean DXA values for men", () => {
    const { lean: r, fat } = powell({ age: 48.6, heightCm: 177.5, weightKg: 85.6, female: false, z: 553.2, rightArm: 284.7, leftArm: 289.9, rightLeg: 243.4, leftLeg: 245.2 });
    expect(fat.arms).toBeCloseTo(2.36, 0); // DXA 2.36 kg
    expect(fat.trunk).toBeCloseTo(14.45, 0); // DXA 14.45 kg
    expect(fat.legs).toBeCloseTo(7.45, 0); // DXA 7.45 kg
    expect(r.arms).toBeCloseTo(6.80, 0); // DXA 6.80 kg
    expect(r.trunk).toBeCloseTo(26.9, 0); // DXA 26.90 kg
    expect(r.legs).toBeCloseTo(20.14, 0); // DXA 20.14 kg
  });
  it("reproduces the study's mean DXA values for women", () => {
    const { lean: r, fat } = powell({ age: 48.6, heightCm: 164.0, weightKg: 70.7, female: true, z: 672.2, rightArm: 366.7, leftArm: 374.4, rightLeg: 276.2, leftLeg: 276.5 });
    expect(fat.arms).toBeCloseTo(2.89, 0);
    expect(fat.trunk).toBeCloseTo(13.29, 0);
    expect(fat.legs).toBeCloseTo(10.15, 0);
    expect(r.arms).toBeCloseTo(3.93, 0);
    expect(r.trunk).toBeCloseTo(20.4, 0);
    expect(r.legs).toBeCloseTo(14.21, 0);
  });
});

describe("segmentalValues", () => {
  const values = {
    weight_kg: 85,
    imp_left_arm_20k_ohm: 300,
    imp_left_arm_100k_ohm: 270,
    imp_right_arm_20k_ohm: 290,
    imp_right_arm_100k_ohm: 262,
    imp_left_leg_20k_ohm: 255,
    imp_left_leg_100k_ohm: 228,
    imp_right_leg_20k_ohm: 255,
    imp_right_leg_100k_ohm: 228,
    imp_trunk_20k_ohm: 28,
    imp_trunk_100k_ohm: 22,
  };
  const person = { female: false, age: 35, heightCm: 178 };

  it("splits lean by 1/impedance and fat evenly", () => {
    const v = segmentalValues(values, person)!;
    expect(v.lean_right_arm_kg).toBeGreaterThan(v.lean_left_arm_kg); // lower impedance
    expect(v.lean_left_leg_kg).toBe(v.lean_right_leg_kg);
    expect(v.lean_left_arm_kg + v.lean_right_arm_kg).toBeGreaterThan(5);
    expect(v.lean_trunk_kg).toBeGreaterThan(20);
    expect(v.fat_left_arm_kg).toBe(v.fat_right_arm_kg); // fat: split evenly
    expect(v.fat_trunk_kg).toBeGreaterThan(5);
  });

  it("needs every segment at both frequencies, weight and height", () => {
    expect(segmentalValues({ ...values, imp_trunk_100k_ohm: 0 }, person)).toBeNull();
    const { weight_kg: _w, ...noWeight } = values;
    expect(segmentalValues(noWeight, person)).toBeNull();
    expect(segmentalValues(values, { ...person, heightCm: 0 })).toBeNull();
  });
});

describe("expectedSegments", () => {
  it("is the study's average at its mean height and BMI", () => {
    // Fenland men: 177.5 cm, BMI 27.2. At BMI 22 they'd be 69.3 kg, so less than the 6.80 kg mean arm lean.
    const e = expectedSegments({ female: false, age: 48.6, heightCm: 177.5 }, "lean");
    expect(e.kg.left_arm).toBe(e.kg.right_arm);
    expect(e.kg.left_arm * 2).toBeGreaterThan(5.5);
    expect(e.kg.left_arm * 2).toBeLessThan(6.8);
    expect(e.spread.trunk).toBe(6.8);
  });
});
