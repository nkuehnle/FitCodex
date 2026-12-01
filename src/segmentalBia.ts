/**
 * Segmental lean mass estimated from an 8-electrode scale's per-limb impedance, with the published
 * equations of Powell et al. 2020 ("Development and validation of total and regional body
 * composition prediction equations from anthropometry and single frequency segmental bioelectrical
 * impedance with DEXA", medRxiv 10.1101/2020.12.16.20248330, CC-BY 4.0): Fenland Study, derived
 * in 10,559 adults aged 30–65 on a 50 kHz standing scale with hand grips (Tanita BC-418) against DXA.
 *
 * Model B, Supplementary Table 3: grams = age·a + height(cm)·b + weight(kg)·c + Z·d
 *   + armsIndex·e + legsIndex·f + constant, where Z is the whole-body impedance, armsIndex =
 *   height(m)² / (left + right arm Z) and legsIndex = height(m)² / (left + right leg Z).
 * The supplement's sideways column labels swap the two indices; the order here is the paper's own
 * worked example (main text), which is also the one that reproduces the study's mean DXA values.
 *
 * Here: each segment at 50 kHz is interpolated between 20 and 100 kHz on log–log axes; whole-body Z
 * is right arm + trunk + right leg (hand to foot, as the Tanita's ≈ 553 Ω mean implies). Arms and
 * legs come out as pairs and are split by each side's share of 1/Z (lean ∝ length²/Z, same length).
 */

type Coef = [age: number, height: number, weight: number, z: number, arms: number, legs: number, constant: number];

const LEAN: Record<"male" | "female", Record<"arms" | "trunk" | "legs", Coef>> = {
  male: {
    arms: [-17.35, 0, 28.61, -2.614, 1081000, -320194, 2739],
    trunk: [0, 98.22, 95.62, -8.583, 1185000, 177699, -1711],
    legs: [-59.64, 95.58, 79.11, -8.686, 0, 977288, -2272],
  },
  female: {
    arms: [-7.8, 0, 21.5, -1.011, 797217, -112363, 1089],
    trunk: [-18.5, 133.2, 66.8, -9.029, 742060, 164848, -2740],
    legs: [-45.7, 90.0, 72.2, -5.684, 0, 849490, -3812],
  },
};

export interface SegmentalInput {
  age: number;
  heightCm: number;
  weightKg: number;
  female: boolean;
  /** Ω at 50 kHz. */
  z: number;
  leftArm: number;
  rightArm: number;
  leftLeg: number;
  rightLeg: number;
}

/** Lean mass in kg for arms, trunk and legs (pairs summed). */
export function powellLean(p: SegmentalInput): { arms: number; trunk: number; legs: number } {
  const h2 = (p.heightCm / 100) ** 2;
  const armsIdx = h2 / (p.leftArm + p.rightArm);
  const legsIdx = h2 / (p.leftLeg + p.rightLeg);
  const at = ([a, h, w, z, e, f, k]: Coef) =>
    (a * p.age + h * p.heightCm + w * p.weightKg + z * p.z + e * armsIdx + f * legsIdx + k) / 1000;
  const c = LEAN[p.female ? "female" : "male"];
  return { arms: at(c.arms), trunk: at(c.trunk), legs: at(c.legs) };
}

/** Resistance at 50 kHz from 20 and 100 kHz, interpolated on log–log axes. */
function at50(r20: number, r100: number): number {
  const t = Math.log(50 / 20) / Math.log(100 / 20);
  return Math.exp(Math.log(r20) + t * (Math.log(r100) - Math.log(r20)));
}

/** Estimated `lean_<segment>_kg` values for a scan with all five segments at 20 and 100 kHz, or
 *  null when anything is missing. */
export function segmentalLeanValues(
  values: Record<string, number>,
  person: { female: boolean; age: number; heightCm: number },
): Record<string, number> | null {
  const seg = (s: string) => {
    const a = values[`imp_${s}_20k_ohm`];
    const b = values[`imp_${s}_100k_ohm`];
    return a > 0 && b > 0 ? at50(a, b) : null;
  };
  const [la, ra, ll, rl, tr] = ["left_arm", "right_arm", "left_leg", "right_leg", "trunk"].map(seg);
  const w = values.weight_kg;
  if (la == null || ra == null || ll == null || rl == null || tr == null || !(w > 0) || !(person.heightCm > 0)) return null;
  const lean = powellLean({ ...person, weightKg: w, z: ra + tr + rl, leftArm: la, rightArm: ra, leftLeg: ll, rightLeg: rl });
  const share = (mine: number, other: number) => 1 / mine / (1 / mine + 1 / other);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    lean_left_arm_kg: r2(lean.arms * share(la, ra)),
    lean_right_arm_kg: r2(lean.arms * share(ra, la)),
    lean_trunk_kg: r2(lean.trunk),
    lean_left_leg_kg: r2(lean.legs * share(ll, rl)),
    lean_right_leg_kg: r2(lean.legs * share(rl, ll)),
  };
}
