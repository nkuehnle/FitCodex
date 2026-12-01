import { describe, expect, it } from "vitest";
import { powellLean, segmentalLeanValues } from "./segmentalBia";

// Fenland derivation sample means (Powell et al. 2020, Table 1): at the mean inputs the equations
// give about the mean DXA lean mass.
describe("powellLean", () => {
  it("reproduces the study's mean DXA values for men", () => {
    const r = powellLean({ age: 48.6, heightCm: 177.5, weightKg: 85.6, female: false, z: 553.2, rightArm: 284.7, leftArm: 289.9, rightLeg: 243.4, leftLeg: 245.2 });
    expect(r.arms).toBeCloseTo(6.80, 0); // DXA 6.80 kg
    expect(r.trunk).toBeCloseTo(26.9, 0); // DXA 26.90 kg
    expect(r.legs).toBeCloseTo(20.14, 0); // DXA 20.14 kg
  });
  it("reproduces the study's mean DXA values for women", () => {
    const r = powellLean({ age: 48.6, heightCm: 164.0, weightKg: 70.7, female: true, z: 672.2, rightArm: 366.7, leftArm: 374.4, rightLeg: 276.2, leftLeg: 276.5 });
    expect(r.arms).toBeCloseTo(3.93, 0);
    expect(r.trunk).toBeCloseTo(20.4, 0);
    expect(r.legs).toBeCloseTo(14.21, 0);
  });
});

describe("segmentalLeanValues", () => {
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

  it("splits each pair by 1/impedance", () => {
    const v = segmentalLeanValues(values, person)!;
    expect(v.lean_right_arm_kg).toBeGreaterThan(v.lean_left_arm_kg); // lower impedance
    expect(v.lean_left_leg_kg).toBe(v.lean_right_leg_kg);
    expect(v.lean_left_arm_kg + v.lean_right_arm_kg).toBeGreaterThan(5);
    expect(v.lean_trunk_kg).toBeGreaterThan(20);
  });

  it("needs every segment at both frequencies, weight and height", () => {
    expect(segmentalLeanValues({ ...values, imp_trunk_100k_ohm: 0 }, person)).toBeNull();
    const { weight_kg: _w, ...noWeight } = values;
    expect(segmentalLeanValues(noWeight, person)).toBeNull();
    expect(segmentalLeanValues(values, { ...person, heightCm: 0 })).toBeNull();
  });
});
