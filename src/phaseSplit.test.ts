import { describe, expect, it } from "vitest";
import type { InBodyScan, MeasurementRow, WeighInRow } from "./api";
import { phaseSplit } from "./phaseSplit";

const weigh = (at: string, weight_kg: number): WeighInRow => ({ id: 0, at, weight_kg, source: "manual" }) as WeighInRow;
const tape = (at: string, part: string, value: number): MeasurementRow => ({ id: 0, at, part, value }) as MeasurementRow;
const scan = (at: string, weight_kg: number, pbf: number): InBodyScan =>
  ({ id: 1, measured_at_local: at, values: { weight_kg, pbf }, device: null, notes: null }) as InBodyScan;
const now = new Date(2026, 5, 1);

describe("phaseSplit", () => {
  it("splits a gain between two InBody scans, using the scans' own weights", () => {
    const scans = [scan("2026-01-05 09:00:00", 80, 15), scan("2026-04-20 09:00:00", 85, 16)];
    const r = phaseSplit("2026-01-01", "2026-04-30", now, [], scans, [], "male", 180)!;
    expect(r.method).toBe("scans");
    expect(r.weightKg).toBeCloseTo(5, 6);
    // 12 kg of fat became 13.6.
    expect(r.fatKg).toBeCloseTo(1.6, 6);
    expect(r.leanKg).toBeCloseTo(3.4, 6);
  });

  it("falls back to the tape, and needs a weigh-in near each reading", () => {
    const m = [
      tape("2026-01-03 08:00:00", "waist", 84),
      tape("2026-01-03 08:00:00", "neck", 38),
      tape("2026-03-20 08:00:00", "waist", 86),
      tape("2026-03-20 08:00:00", "neck", 39),
    ];
    const w = [weigh("2026-01-02 08:00:00", 80), weigh("2026-03-21 08:00:00", 84)];
    const r = phaseSplit("2026-01-01", null, now, m, [], w, "male", 180)!;
    expect(r.method).toBe("navy");
    expect(r.weightKg).toBeCloseTo(4, 6);
    expect(r.fatKg + r.leanKg).toBeCloseTo(4, 6);
    // No weigh-in near the second reading: nothing to split.
    expect(phaseSplit("2026-01-01", null, now, m, [], w.slice(0, 1), "male", 180)).toBeNull();
  });

  it("needs readings in two different weeks, one each is enough, inside the stretch", () => {
    const scans = [scan("2026-01-05 09:00:00", 80, 15), scan("2026-01-10 09:00:00", 80.5, 15.1)];
    expect(phaseSplit("2026-01-01", "2026-04-30", now, [], scans, [], "male", 180)).toBeNull();
    scans.push(scan("2026-01-12 09:00:00", 81, 15));
    const r = phaseSplit("2026-01-01", "2026-04-30", now, [], scans, [], "male", 180)!;
    // Under two weeks apart: no reading counts at both ends.
    expect(r.n).toEqual([1, 2]);
    expect(r.weightKg).toBeCloseTo(0.75, 6);
    const far = [scan("2025-06-01 09:00:00", 78, 15), scan("2026-04-20 09:00:00", 85, 16)];
    expect(phaseSplit("2026-01-01", "2026-04-30", now, [], far, [], "male", 180)).toBeNull();
  });

  const arb = (at: string, values: Record<string, number>): InBodyScan =>
    ({ id: 2, measured_at_local: at, values, device: null, notes: null, source: "arboleaf" }) as InBodyScan;
  const day = (i: number) => {
    const d = new Date(2026, 10, 1 + i);
    return `2026-11-${String(d.getDate()).padStart(2, "0")} 07:00:00`;
  };

  it("uses a scale's fat mass when it has no %, and averages each end's week", () => {
    // Four readings a week for four weeks; fat mass 15 → 14, weight 80 → 80.5, with noise.
    const scans = [0, 2, 4, 6, 7, 9, 11, 13, 14, 16, 18, 20, 21, 23, 25, 27].map((i) =>
      arb(day(i), { weight_kg: 80 + (0.5 * i) / 27 + (i % 2 ? 0.3 : -0.3), body_fat_mass_kg: 15 - i / 27 }),
    );
    const r = phaseSplit("2026-11-01", null, new Date(2026, 11, 1), [], scans, [], "male", 180)!;
    expect(r.method).toBe("scans");
    expect(r.source).toBe("arboleaf");
    expect(r.n).toEqual([4, 4]);
    expect(r.fatKg).toBeLessThan(-0.6);
    expect(r.leanKg).toBeGreaterThan(0.8);
  });

  it("never mixes devices", () => {
    // An InBody scan at the start and Arboleaf at the end: only Arboleaf has two readings a week apart.
    const scans = [scan("2026-11-01 09:00:00", 80, 15), arb(day(20), { weight_kg: 81, pbf: 20 }), arb(day(27), { weight_kg: 81, pbf: 20 })];
    const r = phaseSplit("2026-11-01", null, new Date(2026, 11, 1), [], scans, [], "male", 180)!;
    expect(r.source).toBe("arboleaf");
    expect(r.weightKg).toBeCloseTo(0, 6);
  });

  it("covers an open range, and leaves out readings outside it when told to", () => {
    const scans = [scan("2025-06-01 09:00:00", 78, 15), scan("2025-12-25 09:00:00", 79, 15), scan("2026-04-20 09:00:00", 85, 16)];
    const run = (start: string | null) => phaseSplit(start, null, now, [], scans, [], "male", 180, null, { edgeDays: 0 });
    expect(run(null)!.weightKg).toBeCloseTo(7, 6);
    expect(run("2026-01-01")).toBeNull();
  });

  it("can compare the ends of the trend, so an odd last reading counts for less", () => {
    // Steady 80 → 82.9 kg at 15 % fat, then one reading 3 kg high.
    const scans = Array.from({ length: 30 }, (_, i) => arb(day(i), { weight_kg: 80 + i * 0.1 + (i === 29 ? 3 : 0), pbf: 15 }));
    const r = phaseSplit("2026-11-01", null, new Date(2026, 11, 1), [], scans, [], "male", 180, null, { trendSpan: () => 1 / 3 })!;
    expect(r.readings).toBe(30);
    expect(r.weightKg).toBeGreaterThan(2.9);
    expect(r.weightKg).toBeLessThan(5.9);
    expect(r.fatKg).toBeCloseTo(r.weightKg * 0.15, 6);
  });

  it("estimates fat from segment readings when the scale gives no fat", () => {
    const seg = (w: number, k: number) => ({
      weight_kg: w,
      imp_left_arm_20k_ohm: 300 * k, imp_left_arm_100k_ohm: 270 * k, imp_right_arm_20k_ohm: 290 * k, imp_right_arm_100k_ohm: 262 * k,
      imp_left_leg_20k_ohm: 255 * k, imp_left_leg_100k_ohm: 228 * k, imp_right_leg_20k_ohm: 252 * k, imp_right_leg_100k_ohm: 226 * k,
      imp_trunk_20k_ohm: 28, imp_trunk_100k_ohm: 22,
    });
    const scans = [arb(day(0), seg(80, 1)), arb(day(25), seg(81, 0.97))];
    expect(phaseSplit("2026-11-01", null, new Date(2026, 11, 1), [], scans, [], "male", 180)).toBeNull(); // no age
    const r = phaseSplit("2026-11-01", null, new Date(2026, 11, 1), [], scans, [], "male", 180, 35)!;
    expect(r.method).toBe("segmental");
    expect(r.weightKg).toBeCloseTo(1, 6);
    expect(r.leanKg).toBeGreaterThan(0); // lower impedance: more lean
  });

  it("prefers the Navy method to RFM", () => {
    const m = [
      tape("2026-01-03 08:00:00", "waist", 84),
      tape("2026-01-03 08:00:00", "neck", 38),
      tape("2026-03-20 08:00:00", "waist", 86),
      tape("2026-03-20 08:00:00", "neck", 39),
    ];
    const w = [weigh("2026-01-02 08:00:00", 80), weigh("2026-03-21 08:00:00", 84)];
    expect(phaseSplit("2026-01-01", null, now, m, [], w, "male", 180)!.method).toBe("navy");
    expect(phaseSplit("2026-01-01", null, now, m.filter((x) => x.part === "waist"), [], w, "male", 180)!.method).toBe("rfm");
  });
});
