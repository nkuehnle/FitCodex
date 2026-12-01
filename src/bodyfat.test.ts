import { describe, expect, it } from "vitest";
import type { MeasurementRow, WeighInRow } from "./api";
import { bodyFatSeries, navyBodyFat, recentAverage, relativeFatMass, weekAverage, weightSplit } from "./bodyfat";

describe("body fat estimates", () => {
  it("takes the muscle share of lean mass from InBody scans", () => {
    const scan = { id: 1, measured_at_local: "2026-01-01 08:00:00", device: null, notes: null, values: { smm_kg: 40, fat_free_mass_kg: 70 } };
    const s = bodyFatSeries([], [scan], [], "male", 178);
    expect(s.muscleShareFromScans).toBe(true);
    expect(s.muscleShare).toBeCloseTo(40 / 70);
  });

  it("Navy method matches the published formula", () => {
    // 178 cm, waist 86, neck 38 → ~17.2 %
    expect(navyBodyFat("male", 178, 86, 38)).toBeCloseTo(17.2, 1);
    expect(navyBodyFat("female", 165, 75, 33)).toBeNull(); // needs hips
    expect(navyBodyFat("female", 165, 75, 33, 100)).toBeCloseTo(29.9, 0);
  });

  it("RFM uses height and waist", () => {
    expect(relativeFatMass("male", 178, 86)).toBeCloseTo(22.6, 1);
    expect(relativeFatMass("female", 178, 86)).toBeCloseTo(34.6, 1);
  });

  it("pairs each waist with a nearby neck and weigh-in", () => {
    const m = (id: number, at: string, part: string, value: number): MeasurementRow => ({ id, at, part, value }) as MeasurementRow;
    const rows = [
      m(1, "2026-10-01 08:00:00", "waist", 86),
      m(2, "2026-10-03 08:00:00", "neck", 38),
      m(3, "2026-06-01 08:00:00", "waist", 90), // no neck within two weeks: RFM only
    ];
    const w: WeighInRow[] = [{ id: 1, at: "2026-10-02 08:00:00", weight_kg: 80, source: "manual" }];
    const s = bodyFatSeries(rows, [], w, "male", 178);
    expect(s.rfm).toHaveLength(2);
    expect(s.navy).toHaveLength(1);
    expect(s.leanEstimated[0].v).toBeCloseTo(80 * (1 - 0.172), 0);
    expect(s.fatEstimated[0].v).toBeCloseTo(80 * 0.172, 0);
    // No scans: muscle is the typical 56 % of lean mass.
    expect(s.muscleShareFromScans).toBe(false);
    expect(s.smmEstimated[0].v).toBeCloseTo(s.leanEstimated[0].v * 0.56, 5);
  });
});

describe("weightSplit", () => {
  const day = (d: number) => new Date(2026, 10, 1 + d);
  // Four readings a week for five weeks: lean flat at 65 kg ± noise, fat falling 0.5 kg a week.
  const days = [0, 2, 4, 6, 7, 9, 11, 13, 14, 16, 18, 20, 21, 23, 25, 27, 28, 30, 32, 34];
  const lean = days.map((d, i) => ({ t: day(d), v: 65 + (i % 2 ? 0.4 : -0.4) }));
  const fat = days.map((d) => ({ t: day(d), v: 15 - (0.5 * d) / 7 }));

  it("splits the change from 7-day averages at each end", () => {
    const s = weightSplit(lean, fat)!;
    expect(s.n).toEqual([4, 4]);
    expect(s.lean).toBeCloseTo(0, 5); // the day-to-day swing averages out
    expect(s.fat / s.weeks).toBeCloseTo(-0.5, 2); // within an hour (DST)
  });

  it("needs two weeks between the ends", () => {
    expect(weightSplit(lean.slice(0, 6), fat.slice(0, 6))).toBeNull();
  });

  it("averages the week before a date", () => {
    expect(weekAverage(fat, { end: day(34) })!.n).toBe(4);
    expect(weekAverage(fat, { end: day(100) })).toBeNull();
  });
});

describe("recentAverage", () => {
  const at = (d: number, v: number) => ({ t: new Date(2026, 5, 1 + d), v });
  it("weighs a week-old reading half as much as the latest", () => {
    expect(recentAverage([at(0, 10), at(7, 20)])).toBeCloseTo((0.5 * 10 + 20) / 1.5, 6);
  });
  it("ignores readings more than four half-lives old, and is the latest alone when sparse", () => {
    expect(recentAverage([at(0, 10), at(60, 20)])).toBe(20);
    expect(recentAverage([])).toBeNull();
  });
});
