import { useState } from "react";
import type { InBodyScan, MeasurementRow, WeighInRow } from "../api";
import { usePrefs } from "../App";
import type { Range } from "../charts/RangePicker";
import type { GoalStretch } from "../charts/corridor";
import { chartSpan } from "../charts/TimeSeriesChart";
import { formatDate, parseLocal, toUnit } from "../format";
import { GOAL_TEXT } from "../goal";
import { METHOD_TEXT, phaseReadings, phaseSplit, type Person } from "../phaseSplit";
import { MASS_KEY } from "./BodyCompCard";

type Stretch = GoalStretch & { phase_id: number };

const sourceName = (s: string) => (s === "inbody" ? "InBody" : s.charAt(0).toUpperCase() + s.slice(1));

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const TREND_KEY = "fitledger.body.weightWentTrend";

/** How the change in weight over the chosen range, or one goal phase, divided into fat and lean. */
export function WeightWentCard({
  range,
  goals,
  rows,
  scans,
  measurements,
  person,
}: {
  range: Range;
  goals: Stretch[];
  rows: WeighInRow[];
  scans: InBodyScan[];
  measurements: MeasurementRow[];
  person: Person;
}) {
  const { unit } = usePrefs();
  const [picked, setPicked] = useState<number | null>(null);
  const [trend, setTrendState] = useState(() => {
    try {
      return localStorage.getItem(TREND_KEY) === "1";
    } catch {
      return false;
    }
  });
  const setTrend = (on: boolean) => {
    setTrendState(on);
    try {
      localStorage.setItem(TREND_KEY, on ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  };
  // The page's range can itself be a goal phase; readings just outside a phase still count for it.
  const phase = goals.find((g) => (picked != null ? g.phase_id === picked : range.key === `phase-${g.phase_id}`));
  const [start, end] = phase ? [phase.start_date, phase.end_date] : [range.from, range.to];
  const edgeDays = phase ? undefined : 0;
  const now = new Date();
  // Trend smooths as much as the mass plot does.
  const trendSpan = trend ? (n: number) => chartSpan(MASS_KEY, n) : undefined;
  const s = phaseSplit(start, end, now, measurements, scans, rows, person.sex, person.heightCm, person.age, { edgeDays, trendSpan });
  const signed = (kg: number) => {
    const v = Math.abs(toUnit(kg, unit)).toFixed(1);
    return `${Number(v) === 0 ? "" : kg > 0 ? "+" : "−"}${v} ${unit}`;
  };
  const label = (x: Stretch) =>
    `${GOAL_TEXT[x.goal]} · ${parseLocal(x.start_date).toLocaleDateString(undefined, { month: "short", year: "numeric" })}${x.end_date ? "" : " (now)"}`;
  const summary = (x: NonNullable<typeof s>) => {
    if (Math.abs(x.weightKg) < 0.5) return "Weight about steady.";
    if (Math.sign(x.fatKg) !== Math.sign(x.leanKg)) return `Fat ${x.fatKg < 0 ? "down" : "up"}, lean ${x.leanKg < 0 ? "down" : "up"}.`;
    const fat = Math.round((x.fatKg / x.weightKg) * 100);
    return `${fat}% of the ${x.weightKg < 0 ? "loss" : "gain"} was fat, ${100 - fat}% lean.`;
  };
  // What there is to go on when it can't split: the method with the most readings.
  const found = () => {
    const best = phaseReadings(start, end, now, measurements, scans, rows, person, edgeDays)
      .filter((r) => r.readings.length)
      .sort((a, b) => b.readings.length - a.readings.length)[0];
    if (!best) return "No body-fat readings here. ";
    const r = best.readings;
    const what = best.source && best.method === "scans" ? `${sourceName(best.source)} scan` : "body-fat reading";
    return r.length > 1
      ? `${r.length} ${what}s here, ${formatDate(iso(r[0].t))} to ${formatDate(iso(r[r.length - 1].t))}. `
      : `1 ${what} here, ${formatDate(iso(r[0].t))}. `;
  };
  const count = (n: number) => `${n} reading${n > 1 ? "s" : ""}`;
  return (
    <section className="card">
      <h2 className="section-title">Where the weight went</h2>
      <div className="row small" style={{ marginTop: 0 }}>
        {goals.length > 0 && (
          <select className="select inline" aria-label="Period" value={picked ?? ""} onChange={(e) => setPicked(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Range above ({range.label})</option>
            {[...goals].reverse().map((x) => (
              <option key={x.phase_id} value={x.phase_id}>
                {label(x)}
              </option>
            ))}
          </select>
        )}
        <div className="segmented small" style={{ marginBottom: 0 }}>
          <button className={!trend ? "active" : ""} onClick={() => setTrend(false)}>
            Week averages
          </button>
          <button className={trend ? "active" : ""} onClick={() => setTrend(true)}>
            Trend
          </button>
        </div>
      </div>
      {s ? (
        <>
          <div className="stats-row compact">
            {(
              [
                ["Weight", s.weightKg],
                ["Fat", s.fatKg],
                ["Lean", s.leanKg],
              ] as const
            ).map(([name, kg]) => (
              <div key={name} className="stat">
                <div className="stat-value">{signed(kg)}</div>
                <div className="stat-label">
                  {name} · {signed(kg / s.weeks)}/wk
                </div>
              </div>
            ))}
          </div>
          <p>{summary(s)}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {formatDate(iso(s.from))} to {formatDate(iso(s.to))}, from {s.source && s.method === "scans" ? `${sourceName(s.source)} ` : ""}
            {METHOD_TEXT[s.method]}:{" "}
            {trend
              ? `the ends of the smoothed trend through ${count(s.readings)}, smoothed as much as the lean, muscle and fat plot.`
              : `the first week's average (${count(s.n[0])}) against the last week's (${count(s.n[1])}).`}{" "}
            {s.method === "scans" || s.method === "segmental"
              ? `Scans swing with hydration, so treat this as within ${unit === "lb" ? "a couple of pounds" : "a kilo or so"}${!trend && Math.min(...s.n) === 1 ? ", more with a single reading at an end" : ""}.`
              : "Tape estimates are rough: good for the direction, not the decimal."}{" "}
            Lean includes water and glycogen, which rise on a gain and fall on a cut.
          </p>
        </>
      ) : (
        <p className="muted small" style={{ marginBottom: 0 }}>
          {found()}
          This needs two readings of the same kind at least a week apart: body-composition scans from one device, or waist and neck with a
          weigh-in close by. <a href="#/body/data/body">Measure now</a>
        </p>
      )}
    </section>
  );
}
