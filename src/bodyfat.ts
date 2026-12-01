import type { InBodyScan, MeasurementRow, WeighInRow } from "./api";
import { parseLocal } from "./format";

export type Sex = "male" | "female";

/** US Navy circumference method (cm). Women also need hips. */
export function navyBodyFat(sex: Sex, heightCm: number, waistCm: number, neckCm: number, hipsCm?: number): number | null {
  const log = Math.log10;
  if (sex === "male") {
    if (waistCm <= neckCm) return null;
    return 495 / (1.0324 - 0.19077 * log(waistCm - neckCm) + 0.15456 * log(heightCm)) - 450;
  }
  if (hipsCm == null || waistCm + hipsCm <= neckCm) return null;
  return 495 / (1.29579 - 0.35004 * log(waistCm + hipsCm - neckCm) + 0.221 * log(heightCm)) - 450;
}

/** Relative fat mass (Woolcott & Bergman 2018): height and waist only. */
export function relativeFatMass(sex: Sex, heightCm: number, waistCm: number): number {
  return 64 - (20 * heightCm) / waistCm + (sex === "female" ? 12 : 0);
}

export interface Pt {
  t: Date;
  v: number;
}

export interface BodyFatSeries {
  measured: Pt[];
  logged: Pt[];
  navy: Pt[];
  rfm: Pt[];
  /** Lean (fat-free) mass in kg: weight × (1 − body fat), and InBody's own reading. */
  leanEstimated: Pt[];
  leanMeasured: Pt[];
  smm: Pt[];
  /** Skeletal muscle estimated as lean mass × your InBody muscle share (see `muscleShare`). */
  smmEstimated: Pt[];
  /** Fat mass in kg: weight × body fat, and InBody's reading. */
  fatEstimated: Pt[];
  fatMeasured: Pt[];
  /** Skeletal muscle ÷ fat-free mass: averaged over your scans, else a typical 0.56. */
  muscleShare: number;
  muscleShareFromScans: boolean;
}

const TYPICAL_MUSCLE_SHARE = 0.56;

const DAY = 86400000;

/** The value of the reading closest in time to `t`, if one is within `maxDays`. */
function nearest(rows: Pt[], t: Date, maxDays: number): number | null {
  let best: Pt | null = null;
  for (const r of rows) if (!best || Math.abs(+r.t - +t) < Math.abs(+best.t - +t)) best = r;
  return best && Math.abs(+best.t - +t) <= maxDays * DAY ? best.v : null;
}

/**
 * Body fat over time from every source there is: InBody scans, body fat logged in Strong, and the
 * Navy and RFM estimates from tape measurements (each waist reading, with the nearest neck/hips
 * within two weeks). Lean mass uses the nearest weigh-in within a week of each estimate.
 */
export function bodyFatSeries(
  measurements: MeasurementRow[],
  scans: InBodyScan[],
  weighIns: WeighInRow[],
  sex: Sex | null,
  heightCm: number | null,
): BodyFatSeries {
  const part = (p: string): Pt[] =>
    measurements.filter((m) => m.part === p).map((m) => ({ t: parseLocal(m.at), v: m.value }));
  const scanPts = (k: string): Pt[] =>
    scans.filter((s) => s.values[k] != null).map((s) => ({ t: parseLocal(s.measured_at_local), v: s.values[k] }));
  const weights = weighIns.map((w) => ({ t: parseLocal(w.at), v: w.weight_kg }));

  const navy: Pt[] = [];
  const rfm: Pt[] = [];
  if (sex && heightCm) {
    const neck = part("neck");
    const hips = part("hips");
    for (const w of part("waist")) {
      rfm.push({ t: w.t, v: relativeFatMass(sex, heightCm, w.v) });
      const n = nearest(neck, w.t, 14);
      const h = nearest(hips, w.t, 14);
      const bf = n == null ? null : navyBodyFat(sex, heightCm, w.v, n, h ?? undefined);
      if (bf != null && bf > 2 && bf < 60) navy.push({ t: w.t, v: bf });
    }
  }
  const logged = part("body_fat_pct");
  const shares = scans
    .filter((x) => x.values.smm_kg && x.values.fat_free_mass_kg)
    .map((x) => x.values.smm_kg / x.values.fat_free_mass_kg);
  const muscleShare = shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : TYPICAL_MUSCLE_SHARE;
  const leanEstimated: Pt[] = [];
  const fatEstimated: Pt[] = [];
  for (const p of [...navy, ...logged].sort((a, b) => +a.t - +b.t)) {
    const kg = nearest(weights, p.t, 7);
    if (kg == null) continue;
    leanEstimated.push({ t: p.t, v: kg * (1 - p.v / 100) });
    fatEstimated.push({ t: p.t, v: (kg * p.v) / 100 });
  }
  const by = (a: Pt, b: Pt) => +a.t - +b.t;
  return {
    measured: scanPts("pbf").sort(by),
    logged: logged.sort(by),
    navy,
    rfm,
    leanEstimated,
    leanMeasured: scanPts("fat_free_mass_kg").sort(by),
    smm: scanPts("smm_kg").sort(by),
    smmEstimated: leanEstimated.map((p) => ({ t: p.t, v: p.v * muscleShare })),
    fatEstimated,
    fatMeasured: scanPts("body_fat_mass_kg").sort(by),
    muscleShare,
    muscleShareFromScans: shares.length > 0,
  };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Readings in the 7 days ending at `end` (or starting at `start`), averaged; null when none. */
export function weekAverage(pts: Pt[], at: { end: Date } | { start: Date }): { v: number; t: Date; n: number } | null {
  // Seven days: (end − 7 d, end] or [start, start + 7 d).
  const inWeek = pts.filter((p) =>
    "end" in at ? +p.t > +at.end - 7 * DAY && +p.t <= +at.end : +p.t >= +at.start && +p.t < +at.start + 7 * DAY,
  );
  return inWeek.length ? { v: mean(inWeek.map((p) => p.v)), t: new Date(mean(inWeek.map((p) => +p.t))), n: inWeek.length } : null;
}

export interface WeightSplit {
  from: Date;
  to: Date;
  weeks: number;
  /** kg, end minus start. */
  lean: number;
  fat: number;
  /** Readings averaged at each end. */
  n: [number, number];
}

/** How the change in weight divides into lean and fat between the first and the last week of the
 *  readings given (lean and fat from the same scans, already limited to a range): the 7-day
 *  average at each end. Null with less than two weeks between the ends. */
export function weightSplit(lean: Pt[], fat: Pt[]): WeightSplit | null {
  if (lean.length < 2 || fat.length < 2) return null;
  const first = lean[0].t;
  const last = lean[lean.length - 1].t;
  const [l0, f0] = [weekAverage(lean, { start: first }), weekAverage(fat, { start: first })];
  const [l1, f1] = [weekAverage(lean, { end: last }), weekAverage(fat, { end: last })];
  if (!l0 || !f0 || !l1 || !f1) return null;
  const weeks = (+l1.t - +l0.t) / (7 * DAY);
  if (weeks < 2) return null;
  return { from: l0.t, to: l1.t, weeks, lean: l1.v - l0.v, fat: f1.v - f0.v, n: [l0.n, l1.n] };
}

/** Recent average for comparisons: each reading weighs half as much per `halfLifeDays` it is older
 *  than the latest one, over the last four half-lives. With sparse readings it is about the latest. */
export function recentAverage(pts: Pt[], halfLifeDays = 7): number | null {
  if (!pts.length) return null;
  const latest = Math.max(...pts.map((p) => +p.t));
  let sum = 0;
  let weights = 0;
  for (const p of pts) {
    const age = (latest - +p.t) / DAY;
    if (age > 4 * halfLifeDays) continue;
    const w = 0.5 ** (age / halfLifeDays);
    sum += w * p.v;
    weights += w;
  }
  return sum / weights;
}
