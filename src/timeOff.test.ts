import { describe, expect, it } from "vitest";
import type { TimeOff, YearRecap } from "./api";
import { plateaus } from "./charts/stall";
import { slides } from "./pages/YearPage";
import { addDays, isOff, offBands } from "./timeOff";

const off = (start_date: string, end_date: string | null): TimeOff => ({ id: 1, kind: "sick", start_date, end_date });
const at = (iso: string) => new Date(`${iso}T08:00:00`);

describe("time off", () => {
  it("covers its first and last day, and stays open without an end", () => {
    const list = [off("2026-11-02", "2026-11-04"), off("2026-12-20", null)];
    expect(["2026-11-01", "2026-11-02", "2026-11-04", "2026-11-05", "2026-12-31"].map((d) => isOff(list, d))).toEqual([
      false,
      true,
      true,
      false,
      true,
    ]);
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("shades only stretches the data reaches", () => {
    const list = [off("2026-01-02", "2026-01-04"), off("2026-11-02", "2026-11-02"), off("2026-12-20", null)];
    const bands = offBands(list, +at("2026-10-01"), +at("2026-12-01"));
    expect(bands.map((b) => [b.start.getDate(), b.end?.getDate()])).toEqual([[2, 3]]);
    expect(offBands(list, Infinity, -Infinity)).toEqual([]);
  });

  it("doesn't count towards a plateau", () => {
    const pts = ["2026-11-01", "2026-11-03", "2026-11-05", "2026-11-27", "2026-11-30"].map((d) => ({ t: at(d), v: 100 }));
    expect(plateaus(pts)).toHaveLength(1);
    expect(plateaus(pts, [off("2026-11-06", "2026-11-16")])).toEqual([]);
  });
});

describe("year in training", () => {
  const totals = { workouts: 187, days: 187, duration_s: 666082, volume_kg: 1601881, sets: 2922, reps: 31378 };
  const empty: YearRecap = {
    year: 2024,
    years: [2024],
    totals: { ...totals, workouts: 1, volume_kg: 0 },
    before: null,
    months: [1, ...Array(11).fill(0)],
    weekdays: [1, 0, 0, 0, 0, 0, 0],
    longest_streak: 1,
    days_off: 0,
    prs: 0,
    heaviest: null,
    improved: [],
    favorites: [],
    muscles: [],
    cardio: { sessions: 0, duration_s: 0, distance_m: 0 },
  };

  it("leaves out cards with nothing to say", () => {
    const s = slides(empty, "lb", {});
    expect(s.map((x) => x.title)).toEqual(["2024 in training"]);
    expect(s[0].lines).toEqual([]);
  });

  it("compares with the year before", () => {
    const r = { ...empty, totals, before: { ...totals, workouts: 200 }, days_off: 1 };
    const s = slides(r, "kg", {});
    expect(s[0].lines).toEqual(["13 fewer than in 2023."]);
    expect(s.map((x) => x.title)).toEqual(["2024 in training", "Weight moved", "Showing up"]);
    expect(s[1].lines).toEqual(["About as much as 1,068 cars."]);
  });
});
