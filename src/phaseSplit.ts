import type { InBodyScan, MeasurementRow, WeighInRow } from "./api";
import { bodyFatSeries, type Pt, type Sex } from "./bodyfat";
import { parseLocal } from "./format";
import { segmentalValues } from "./segmentalBia";

/** How a stretch's weight change divides into lean and fat, from body-fat readings at each end. */
export interface PhaseSplit {
  /** Where the body-fat readings came from. */
  method: Method;
  /** The scale or device, for scans (`inbody`, `arboleaf`, …). */
  source?: string;
  /** The first and last readings used (they may not span the whole stretch). */
  from: Date;
  to: Date;
  /** Readings averaged at each end (the first and last week). */
  n: [number, number];
  /** kg between the two ends. */
  weightKg: number;
  fatKg: number;
  leanKg: number;
}

type Method = "scans" | "segmental" | "navy" | "logged" | "rfm";

const DAY = 86_400_000;
/** Readings up to this many days outside the stretch still count for it. */
const EDGE_DAYS = 14;
/** The first and last readings must be at least this far apart for the difference to mean anything. */
export const MIN_SPAN_DAYS = 21;
/** Each end averages the readings in its first or last week: single readings swing with hydration. */
const END_DAYS = 7;
/** A tape reading needs a weigh-in within this many days. */
const WEIGHT_DAYS = 10;

/** Most to least trustworthy: the scale's own body fat, then its segment readings through the
 *  published equations, then the tape (Navy before RFM, which uses the waist alone). */
const METHODS: Method[] = ["scans", "segmental", "navy", "logged", "rfm"];

export const METHOD_TEXT: Record<Method, string> = {
  scans: "body-composition scans",
  segmental: "your scale's arm, leg and trunk readings (Powell et al. 2020)",
  navy: "the Navy tape method (waist and neck)",
  logged: "body fat you logged",
  rfm: "waist and height (RFM)",
};

/** A reading: when, weight and fat mass (kg). */
interface Reading {
  t: Date;
  kg: number;
  fatKg: number;
}

function nearest(rows: Pt[], t: Date, maxDays: number): number | null {
  let best: Pt | null = null;
  for (const r of rows) if (!best || Math.abs(+r.t - +t) < Math.abs(+best.t - +t)) best = r;
  return best && Math.abs(+best.t - +t) <= maxDays * DAY ? best.v : null;
}

/** Body fat % of a scan: its own, else from its fat mass. */
function scanPbf(s: InBodyScan): number | null {
  const v = s.values;
  if (v.pbf > 0) return v.pbf;
  if (v.body_fat_mass_kg > 0 && v.weight_kg > 0) return (v.body_fat_mass_kg / v.weight_kg) * 100;
  return null;
}

export interface Person {
  sex: Sex | null;
  heightCm: number | null;
  /** Needed only for the segment estimate. */
  age?: number | null;
}

/**
 * Body-fat readings in a stretch (`start`–`end`, local dates; `end` null = still running), grouped
 * by method and, for scans, by device: methods and devices disagree with each other by more than a
 * phase changes you, so a split never mixes them.
 */
export function phaseReadings(
  start: string,
  end: string | null,
  now: Date,
  measurements: MeasurementRow[],
  scans: InBodyScan[],
  weighIns: WeighInRow[],
  person: Person,
): { method: Method; source?: string; readings: Reading[] }[] {
  const lo = parseLocal(start).getTime() - EDGE_DAYS * DAY;
  const hi = (end ? parseLocal(end).getTime() + DAY : now.getTime()) + EDGE_DAYS * DAY;
  const inside = (t: Date) => +t >= lo && +t <= hi;
  const inScans = scans.filter((s) => s.values.weight_kg > 0 && inside(parseLocal(s.measured_at_local)));
  const sources = [...new Set(inScans.map((s) => s.source ?? "inbody"))];
  const out: { method: Method; source?: string; readings: Reading[] }[] = [];
  const by = (a: Reading, b: Reading) => +a.t - +b.t;

  for (const method of METHODS) {
    if (method === "scans" || method === "segmental") {
      for (const source of sources) {
        const readings: Reading[] = [];
        for (const s of inScans.filter((x) => (x.source ?? "inbody") === source)) {
          const t = parseLocal(s.measured_at_local);
          const kg = s.values.weight_kg;
          if (method === "scans") {
            const pbf = scanPbf(s);
            if (pbf != null) readings.push({ t, kg, fatKg: (kg * pbf) / 100 });
          } else if (person.sex && person.heightCm && person.age) {
            const seg = segmentalValues(s.values, { female: person.sex === "female", age: person.age, heightCm: person.heightCm });
            // Arms, legs and trunk: everything but the head, whose fat hardly changes.
            if (seg) readings.push({ t, kg, fatKg: Object.entries(seg).reduce((a, [k, v]) => (k.startsWith("fat_") ? a + v : a), 0) });
          }
        }
        out.push({ method, source, readings: readings.sort(by) });
      }
      continue;
    }
    const s = bodyFatSeries(measurements, scans, weighIns, person.sex, person.heightCm);
    const series = { navy: s.navy, logged: s.logged, rfm: s.rfm }[method];
    // Tape readings borrow the nearest weigh-in from a scale (scans' own rows are left out).
    const scale: Pt[] = weighIns.filter((w) => w.source !== "inbody").map((w) => ({ t: parseLocal(w.at), v: w.weight_kg }));
    const readings: Reading[] = [];
    for (const p of series.filter((p) => inside(p.t))) {
      const kg = nearest(scale, p.t, WEIGHT_DAYS);
      if (kg != null) readings.push({ t: p.t, kg, fatKg: (kg * p.v) / 100 });
    }
    out.push({ method, readings: readings.sort(by) });
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The split from one method's readings: the first week's average against the last week's. */
function splitOf(readings: Reading[]): Omit<PhaseSplit, "method" | "source"> | null {
  if (readings.length < 2) return null;
  const a = readings[0].t;
  const b = readings[readings.length - 1].t;
  if ((+b - +a) / DAY < MIN_SPAN_DAYS) return null;
  const first = readings.filter((r) => +r.t < +a + END_DAYS * DAY);
  const last = readings.filter((r) => +r.t > +b - END_DAYS * DAY);
  const weightKg = mean(last.map((r) => r.kg)) - mean(first.map((r) => r.kg));
  const fatKg = mean(last.map((r) => r.fatKg)) - mean(first.map((r) => r.fatKg));
  return { from: a, to: b, n: [first.length, last.length], weightKg, fatKg, leanKg: weightKg - fatKg };
}

/**
 * Lean and fat change over a stretch, from the most trustworthy method (and, for scans, device)
 * with readings at least `MIN_SPAN_DAYS` apart. Among devices, the one with the most readings.
 */
export function phaseSplit(
  start: string,
  end: string | null,
  now: Date,
  measurements: MeasurementRow[],
  scans: InBodyScan[],
  weighIns: WeighInRow[],
  sex: Sex | null,
  heightCm: number | null,
  age?: number | null,
): PhaseSplit | null {
  const groups = phaseReadings(start, end, now, measurements, scans, weighIns, { sex, heightCm, age });
  for (const method of METHODS) {
    const best = groups
      .filter((g) => g.method === method)
      .map((g) => ({ g, s: splitOf(g.readings) }))
      .filter((x) => x.s)
      .sort((x, y) => y.g.readings.length - x.g.readings.length)[0];
    if (best) return { method, source: best.g.source, ...best.s! };
  }
  return null;
}
