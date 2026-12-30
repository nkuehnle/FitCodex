import type { CardioSession } from "./api";
import { formatClock, parseLocal } from "./format";

/** How an activity's speed reads best: runners think in pace, cyclists in speed, rowers in /500 m. */
export type PaceMode = "pace" | "speed" | "split500";

export function paceMode(name: string): PaceMode {
  const n = name.toLowerCase();
  if (/cycl|bike|spin|elliptical/.test(n)) return "speed";
  if (/\brow|ski ?erg/.test(n)) return "split500";
  return "pace";
}

const M_PER_MI = 1609.344;

/** Distance in the display unit: miles with lb, km with kg. */
export function distText(m: number, unit: "kg" | "lb"): string {
  const v = unit === "lb" ? m / M_PER_MI : m / 1000;
  return `${v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${unit === "lb" ? "mi" : "km"}`;
}

/** "8:13 /mi", "17.5 mph" or "2:05 /500m"; null without both distance and time. */
export function paceText(distanceM: number | null, durationS: number | null, mode: PaceMode, unit: "kg" | "lb"): string | null {
  if (!distanceM || !durationS || distanceM <= 0 || durationS <= 0) return null;
  if (mode === "speed") {
    const perHour = (distanceM / durationS) * 3600;
    return unit === "lb" ? `${(perHour / M_PER_MI).toFixed(1)} mph` : `${(perHour / 1000).toFixed(1)} km/h`;
  }
  if (mode === "split500") return `${formatClock((durationS / distanceM) * 500)} /500m`;
  const per = unit === "lb" ? M_PER_MI : 1000;
  return `${formatClock((durationS / distanceM) * per)} /${unit === "lb" ? "mi" : "km"}`;
}

/** Seconds per mile/km (or per 500 m), for charts where lower is faster; speed modes give mph/km/h. */
export function paceValue(distanceM: number, durationS: number, mode: PaceMode, unit: "kg" | "lb"): number {
  if (mode === "speed") return (distanceM / durationS) * 3600 / (unit === "lb" ? M_PER_MI : 1000);
  if (mode === "split500") return (durationS / distanceM) * 500;
  return (durationS / distanceM) * (unit === "lb" ? M_PER_MI : 1000);
}

/** "25:30", "1:05:00", "45s" or plain minutes ("25") → seconds. */
export function parseTime(t: string): number | null {
  const parts = t.trim().replace(/s$/i, "").split(":").map(Number);
  if (!t.trim() || parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 1) return /s$/i.test(t.trim()) ? parts[0] : parts[0] * 60;
  return parts.reduce((acc, v) => acc * 60 + v, 0);
}

// ---- What each machine shows ------------------------------------------------------------------------

export interface CardioValues {
  distance_m?: number | null;
  duration_s?: number | null;
  floors?: number | null;
  steps?: number | null;
  watts?: number | null;
}

/** A number a machine shows, and where it's stored (`stored = entered × factor`). */
export interface CardioMetric {
  label: string;
  field: "distance_m" | "floors" | "steps" | "watts";
  factor: number;
  digits: number;
}

const isStairs = (name: string) => /stair|step ?mill|stepper/i.test(name);

/** What can be logged for an activity besides time, the usual one first. */
export function cardioMetrics(name: string, unit: "kg" | "lb"): CardioMetric[] {
  const distance: CardioMetric = { label: unit === "lb" ? "mi" : "km", field: "distance_m", factor: unit === "lb" ? M_PER_MI : 1000, digits: 2 };
  const meters: CardioMetric = { label: "Meters", field: "distance_m", factor: 1, digits: 0 };
  const watts: CardioMetric = { label: "Watts", field: "watts", factor: 1, digits: 0 };
  if (isStairs(name))
    return [
      { label: "Floors", field: "floors", factor: 1, digits: 1 },
      { label: "Steps", field: "steps", factor: 1, digits: 0 },
    ];
  if (paceMode(name) === "split500") return [meters, watts];
  if (/cycl|bike|spin/i.test(name)) return [distance, watts];
  if (/swim/i.test(name)) return [meters];
  return [distance];
}

/** "72 floors", "2,000 m", "3.10 mi", "165 W": whatever was logged. */
export function cardioAmounts(v: CardioValues, name: string, unit: "kg" | "lb"): string[] {
  const inMeters = cardioMetrics(name, unit).some((m) => m.field === "distance_m" && m.factor === 1);
  return [
    v.floors ? `${Math.round(v.floors * 10) / 10} floors` : "",
    v.steps ? `${v.steps.toLocaleString()} steps` : "",
    v.distance_m ? (inMeters ? `${Math.round(v.distance_m).toLocaleString()} m` : distText(v.distance_m, unit)) : "",
    v.watts ? `${Math.round(v.watts)} W` : "",
  ].filter(Boolean);
}

/** How fast an activity went: pace, speed, /500 m, floors or steps a minute, or power. */
export interface CardioRate {
  label: string;
  unit: string;
  lowerIsFaster: boolean;
  /** Smallest difference worth mentioning. */
  step: number;
  value: (v: CardioValues) => number | null;
  /** The number alone, without the unit. */
  text: (n: number) => string;
}

/** The rate that suits an activity, given what was logged for it. */
export function cardioRate(name: string, unit: "kg" | "lb", v: CardioValues): CardioRate {
  const perMinute = (field: "floors" | "steps", digits: number): CardioRate => ({
    label: "Speed",
    unit: `${field}/min`,
    lowerIsFaster: false,
    step: 0.5 * 10 ** -digits,
    value: (x) => (x[field] && x.duration_s ? x[field] / (x.duration_s / 60) : null),
    text: (n) => n.toFixed(digits),
  });
  if (isStairs(name)) return v.steps && !v.floors ? perMinute("steps", 0) : perMinute("floors", 1);
  const mode = paceMode(name);
  if (mode === "speed" && v.watts && !v.distance_m)
    return { label: "Power", unit: "W", lowerIsFaster: false, step: 1, value: (x) => x.watts || null, text: (n) => String(Math.round(n)) };
  const speed = mode === "speed";
  return {
    label: speed ? "Speed" : "Pace",
    unit: speed ? (unit === "lb" ? "mph" : "km/h") : mode === "split500" ? "/500m" : unit === "lb" ? "/mi" : "/km",
    lowerIsFaster: !speed,
    step: speed ? 0.05 : 1,
    value: (x) => {
      if (x.distance_m && x.duration_s) return paceValue(x.distance_m, x.duration_s, mode, unit);
      // Rowers and ski ergs tie power to pace: watts = 2.8 / (seconds per meter)³.
      return mode === "split500" && x.watts ? 500 * Math.cbrt(2.8 / x.watts) : null;
    },
    text: (n) => (speed ? n.toFixed(1) : formatClock(n)),
  };
}

/** "8:13 /mi", "3.6 floors/min"; null when it can't be worked out or is already an amount (power). */
export function cardioRateText(v: CardioValues, name: string, unit: "kg" | "lb"): string | null {
  const r = cardioRate(name, unit, v);
  const n = r.label === "Power" ? null : r.value(v);
  return n == null ? null : `${r.text(n)} ${r.unit}`;
}

/** "72 floors · 20:00 · 3.6 floors/min". */
export function cardioText(v: CardioValues, name: string, unit: "kg" | "lb"): string {
  return [...cardioAmounts(v, name, unit), formatClock(v.duration_s ?? null), cardioRateText(v, name, unit)].filter(Boolean).join(" · ");
}

// ---- Weeks ------------------------------------------------------------------------------------------

/** Monday of the week a session falls in, YYYY-MM-DD. */
function weekOf(at: string): string {
  const d = parseLocal(at);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface CardioWeek {
  week: string;
  minutes: number;
  distanceM: number;
  sessions: number;
}

/** Minutes, distance and sessions per week for the last `weeks` weeks (empty weeks included). */
export function weeklyCardio(sessions: CardioSession[], weeks: number, today = new Date()): CardioWeek[] {
  const by = new Map<string, CardioWeek>();
  for (const s of sessions) {
    const k = weekOf(s.at);
    const w = by.get(k) ?? { week: k, minutes: 0, distanceM: 0, sessions: 0 };
    w.minutes += (s.duration_s ?? 0) / 60;
    w.distanceM += s.distance_m ?? 0;
    w.sessions += 1;
    by.set(k, w);
  }
  const p = (n: number) => String(n).padStart(2, "0");
  const out: CardioWeek[] = [];
  const monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(monday);
    d.setDate(d.getDate() - 7 * i);
    const k = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    out.push(by.get(k) ?? { week: k, minutes: 0, distanceM: 0, sessions: 0 });
  }
  return out;
}
