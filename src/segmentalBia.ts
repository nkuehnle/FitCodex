/**
 * Segmental lean and fat mass estimated from an 8-electrode scale's per-limb impedance, with the published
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
 * legs come out as pairs. Lean is split by each side's share of 1/Z (lean ∝ length²/Z, same
 * length); fat barely conducts, so the impedance says nothing about its side: it is split evenly.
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

const FAT: Record<"male" | "female", Record<"arms" | "trunk" | "legs", Coef>> = {
  male: {
    arms: [7.889, -23.08, 62.65, 2.284, -168536, -72640, 856.1],
    trunk: [72.08, -190.4, 512.8, 12.12, -1227000, -814959, 6308],
    legs: [-7.721, 0, 191.1, 3.698, -1105000, 0, -4432],
  },
  female: {
    arms: [12.5, -26.9, 73.4, 1.909, 0, -153495, 983.1],
    trunk: [73.5, -201.9, 494.0, 10.19, 0, -1215000, 7034],
    legs: [-9.0, -26.4, 254.0, 4.913, -1565000, 489408, -3014],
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

type Masses = { arms: number; trunk: number; legs: number };

/** Lean and fat mass in kg for arms, trunk and legs (pairs summed). */
export function powell(p: SegmentalInput): { lean: Masses; fat: Masses } {
  const h2 = (p.heightCm / 100) ** 2;
  const armsIdx = h2 / (p.leftArm + p.rightArm);
  const legsIdx = h2 / (p.leftLeg + p.rightLeg);
  const at = ([a, h, w, z, e, f, k]: Coef) =>
    (a * p.age + h * p.heightCm + w * p.weightKg + z * p.z + e * armsIdx + f * legsIdx + k) / 1000;
  const of = (c: Record<"arms" | "trunk" | "legs", Coef>) => ({ arms: at(c.arms), trunk: at(c.trunk), legs: at(c.legs) });
  const sex = p.female ? "female" : "male";
  return { lean: of(LEAN[sex]), fat: of(FAT[sex]) };
}

/** Resistance at 50 kHz from 20 and 100 kHz, interpolated on log–log axes. */
function at50(r20: number, r100: number): number {
  const t = Math.log(50 / 20) / Math.log(100 / 20);
  return Math.exp(Math.log(r20) + t * (Math.log(r100) - Math.log(r20)));
}

/** Estimated `lean_<segment>_kg` and `fat_<segment>_kg` values for a scan with all five segments at 20 and 100 kHz, or
 *  null when anything is missing. */
export function segmentalValues(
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
  const { lean, fat } = powell({ ...person, weightKg: w, z: ra + tr + rl, leftArm: la, rightArm: ra, leftLeg: ll, rightLeg: rl });
  const share = (mine: number, other: number) => 1 / mine / (1 / mine + 1 / other);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    lean_left_arm_kg: r2(lean.arms * share(la, ra)),
    lean_right_arm_kg: r2(lean.arms * share(ra, la)),
    lean_trunk_kg: r2(lean.trunk),
    lean_left_leg_kg: r2(lean.legs * share(ll, rl)),
    lean_right_leg_kg: r2(lean.legs * share(rl, ll)),
    fat_left_arm_kg: r2(fat.arms / 2),
    fat_right_arm_kg: r2(fat.arms / 2),
    fat_trunk_kg: r2(fat.trunk),
    fat_left_leg_kg: r2(fat.legs / 2),
    fat_right_leg_kg: r2(fat.legs / 2),
  };
}

// ---- Expected values (the "normal" band) ------------------------------------------------------

/** Basic Model (Supplementary Table 3): grams = age·a + height(cm)·b + weight(kg)·c + constant. */
type BasicCoef = [age: number, height: number, weight: number, constant: number];
type Region = "arms" | "trunk" | "legs";
const BASIC: Record<"male" | "female", Record<"lean" | "fat", Record<Region, BasicCoef>>> = {
  male: {
    lean: { arms: [-14.7, 17.0, 57.9, -441], trunk: [9.1, 125.8, 165.5, -10042], legs: [-49.8, 117.2, 143.1, -10478] },
    fat: { arms: [5.9, -26.4, 47.6, 2687], trunk: [57.8, -238.8, 406.4, 19252], legs: [-13.0, -30.3, 145.8, 997.1] },
  },
  female: {
    lean: { arms: [-7.6, 16.0, 36.9, -934.9], trunk: [-19.0, 138.2, 117.7, -9670], legs: [-46.6, 110.4, 118.0, -9968] },
    fat: { arms: [12.7, -28.4, 62.1, 2534], trunk: [74.8, -225.7, 421.3, 16863], legs: [-9.3, -38.8, 221.6, 1294] },
  },
};
/** The Basic Model's error, % of the mean (Supplementary Table 2): the spread among adults of the
 *  same sex, age, height and weight, used as ±1 SD around the expected value. */
const SPREAD: Record<"male" | "female", Record<"lean" | "fat", Record<Region, number>>> = {
  male: { lean: { arms: 10.7, trunk: 6.8, legs: 7.3 }, fat: { arms: 16.9, trunk: 15.7, legs: 18.3 } },
  female: { lean: { arms: 11.2, trunk: 7.2, legs: 7.5 }, fat: { arms: 14.2, trunk: 15.0, legs: 16.2 } },
};
/** Weight for height at BMI 22, the middle of the healthy range. */
const STANDARD_BMI = 22;

export interface Expected {
  /** kg per segment (`left_arm`, …), each side half its pair. */
  kg: Record<string, number>;
  /** ± % of the expected value per segment. */
  spread: Record<string, number>;
}

/** What the study's adults of your sex, age and height weigh in each segment at BMI 22. */
export function expectedSegments(person: { female: boolean; age: number; heightCm: number }, kind: "lean" | "fat"): Expected {
  const sex = person.female ? "female" : "male";
  const w = STANDARD_BMI * (person.heightCm / 100) ** 2;
  const at = ([a, h, wt, k]: BasicCoef) => (a * person.age + h * person.heightCm + wt * w + k) / 1000;
  const c = BASIC[sex][kind];
  const s = SPREAD[sex][kind];
  const kg: Record<string, number> = { trunk: at(c.trunk) };
  const spread: Record<string, number> = { trunk: s.trunk };
  for (const side of ["left", "right"]) {
    kg[`${side}_arm`] = at(c.arms) / 2;
    kg[`${side}_leg`] = at(c.legs) / 2;
    spread[`${side}_arm`] = s.arms;
    spread[`${side}_leg`] = s.legs;
  }
  return { kg, spread };
}
