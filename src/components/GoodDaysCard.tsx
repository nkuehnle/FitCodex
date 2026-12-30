import { useEffect, useState } from "react";
import { api, type GoodDays, type ScoredDay } from "../api";
import { formatDate, formatTime } from "../format";

const n1 = (v: number) => String(Math.round(v * 10) / 10);
const plural = (v: number, one: string) => `${n1(v)} ${one}${Math.round(v * 10) === 10 ? "" : "s"}`;
const FACTORS: Record<string, [string, (v: number) => string]> = {
  sleep_s: ["Sleep the night before", (v) => `${Math.floor(v / 3600)}h ${String(Math.round((v % 3600) / 60)).padStart(2, "0")}m`],
  hrv_ms: ["HRV that morning", (v) => `${Math.round(v)} ms`],
  resting_hr: ["Resting heart rate", (v) => `${Math.round(v)} bpm`],
  kcal_before: ["Calories the day before", (v) => Math.round(v).toLocaleString()],
  start_min: [
    "Start time",
    (v) => formatTime(`2026-01-01 ${String(Math.floor(v / 60)).padStart(2, "0")}:${String(Math.floor(v % 60)).padStart(2, "0")}:00`),
  ],
  rest_days: ["Rest for those muscles", (v) => plural(v, "day")],
  week_sets: ["Sets in the week before", (v) => plural(v, "set")],
};
const names = (kinds: string[]) => kinds.map((k) => lower(FACTORS[k][0])).join(", ");
const lower = (s: string) => (s.startsWith("HRV") ? s : s[0].toLowerCase() + s.slice(1));

/** What your best and worst training days had in common. */
export function GoodDaysCard() {
  const [g, setG] = useState<GoodDays | null>(null);
  useEffect(() => {
    api.goodDays().then(setG);
  }, []);
  if (!g || g.days === 0) return null;
  const found = g.factors.filter((f) => f.verdict !== "none");
  const same = g.factors.filter((f) => f.verdict === "none").map((f) => f.kind);
  const order = g.order && g.order.verdict !== "none" ? g.order : null;
  const days = (label: string, list: ScoredDay[]) =>
    list.length > 0 && (
      <div>
        <div className="section-label">{label}</div>
        {list.map((d) => (
          <a key={d.workout_id} className="start-row small" href={`#/history/${d.workout_id}`}>
            <span>
              {d.name} <span className="muted">· {formatDate(d.date)}</span>
            </span>
            <span className={d.score > 0 ? "success" : "warn"}>
              {d.score > 0 ? "+" : "−"}
              {Math.abs(d.score * 100).toFixed(1)}%
            </span>
          </a>
        ))}
      </div>
    );
  return (
    <section className="card span-2">
      <h2 className="section-title">Good days and bad days</h2>
      {g.days < g.needed ? (
        <p className="muted small">
          This compares your best and worst training days once there are {g.needed} to go on. You have {g.days} so far.
        </p>
      ) : (
        <>
          {found.length > 0 ? (
            <table className="sets small phase-compare good-days">
              <thead>
                <tr>
                  <th />
                  <th scope="col">Good</th>
                  <th scope="col">Bad</th>
                </tr>
              </thead>
              <tbody>
                {found.map((f) => (
                  <tr key={f.kind}>
                    <th scope="row">
                      {FACTORS[f.kind][0]}
                      {f.verdict === "maybe" && <span className="muted"> (maybe)</span>}
                    </th>
                    <td>{FACTORS[f.kind][1](f.good)}</td>
                    <td>{FACTORS[f.kind][1](f.bad)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            !order && (
              <p>
                {g.factors.length
                  ? "Nothing sets your good days apart from your bad ones so far."
                  : `Your days have been too even to compare: ${g.good} good and ${g.bad} bad out of ${g.days}.`}
              </p>
            )
          )}
          {order && (
            <p className="small">
              Lifts did {Math.abs((order.earlier - order.later) * 100).toFixed(1)}% better when they came{" "}
              {order.earlier > order.later
                ? "earlier in the workout than usual than when they came later"
                : "later in the workout than usual than when they came earlier"}
              {order.verdict === "maybe" && " (maybe)"}.
            </p>
          )}
          {same.length > 0 && <p className="muted small">About the same on both: {names(same)}.</p>}
          {g.factors.length > 0 && g.missing.length > 0 && (
            <p className="muted small">Not recorded often enough to compare: {names(g.missing)}.</p>
          )}
          <details className="small">
            <summary>Your best and worst days</summary>
            {days("Best", g.best)}
            {days("Worst", g.worst)}
            <p className="muted">
              From {g.days} days in the last year. A day is good or bad by how its lifts did against their last few sessions, next to the
              days around it: {g.good} good, {g.bad} bad. Planned light days count as bad, and days after a layoff are left out. “Maybe”
              could still be chance, and none of this proves a cause.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
