import { useEffect, useState } from "react";
import { api, type CardioSession, type ExerciseInfo } from "../api";
import { usePrefs } from "../App";
import { BarChart } from "../charts/BarChart";
import { TimeSeriesChart } from "../charts/TimeSeriesChart";
import { ShareButton } from "../share/ShareDialog";
import { cardioAmounts, cardioMetrics, cardioRate, cardioRateText, cardioText, distText, parseTime, weeklyCardio, type CardioMetric } from "../cardio";
import { ProgressHeader } from "../components/ProgressHeader";
import { Stopwatch, useStopwatch, type StopwatchState } from "../components/Stopwatch";
import { formatClock, formatDate, nowLocal, parseLocal } from "../format";

const DEFAULT_GOAL_MIN = 150; // a common weekly guideline for moderate cardio

/** Progress → Cardio: weekly minutes against a goal, each activity's pace trend, and quick logging. */
export default function CardioPage({ log }: { log?: boolean }) {
  const { unit } = usePrefs();
  const [sessions, setSessions] = useState<CardioSession[] | null>(null);
  const [goal, setGoal] = useState(DEFAULT_GOAL_MIN);
  const watch = useStopwatch("cardio-stopwatch:log");
  // A session being timed keeps its form open.
  const [logging, setLogging] = useState(!!log || watch.running || watch.stopped);
  const load = () => api.cardioSessions().then(setSessions);
  useEffect(() => {
    load();
    api.getSetting("cardio_goal_min").then((g) => g && setGoal(Number(g)));
  }, []);
  if (!sessions) return null;

  const weeks = weeklyCardio(sessions, 12);
  const bars = weeks.map((w) => ({
    key: w.week,
    label: formatDate(w.week).replace(/^\w+, /, "").replace(/, \d{4}$/, ""),
    value: Math.round(w.minutes),
    tooltip: `${Math.round(w.minutes)} min · ${w.sessions} session${w.sessions === 1 ? "" : "s"}${w.distanceM ? ` · ${distText(w.distanceM, unit)}` : ""}`,
  }));
  const thisWeek = weeks[weeks.length - 1];
  const activities = [...new Set([...sessions].reverse().map((s) => s.exercise_id))];
  const pct = Math.min(1, thisWeek.minutes / Math.max(1, goal));

  return (
    <div className="page stats-page">
      <ProgressHeader current="cardio" />
      <section className="card">
        <div className="title-row">
          <h2 className="section-title">This week</h2>
          <button className="button small primary" onClick={() => setLogging(!logging)}>
            {logging ? "Close" : "+ Log a session"}
          </button>
        </div>
        {logging && (
          <LogCardio
            watch={watch}
            onSaved={() => {
              setLogging(false);
              load();
            }}
          />
        )}
        <div className="stats-row">
          <div className="stat">
            <div className="stat-value">
              {Math.round(thisWeek.minutes)} <span className="muted small">/ {goal} min</span>
            </div>
            <div className="stat-label">Cardio minutes</div>
          </div>
          <div className="stat">
            <div className="stat-value">{thisWeek.distanceM ? distText(thisWeek.distanceM, unit) : "—"}</div>
            <div className="stat-label">Distance</div>
          </div>
          <div className="stat">
            <div className="stat-value">{thisWeek.sessions}</div>
            <div className="stat-label">Sessions</div>
          </div>
        </div>
        <div className="goal-bar" aria-label={`${Math.round(pct * 100)}% of weekly goal`}>
          <div style={{ width: `${pct * 100}%` }} />
        </div>
        <label className="small muted row">
          Weekly goal
          <input
            className="input mini-input"
            inputMode="numeric"
            defaultValue={goal}
            onBlur={(e) => {
              const v = Number(e.target.value);
              if (v > 0) {
                setGoal(v);
                api.setSetting("cardio_goal_min", String(v));
              }
            }}
          />
          min
        </label>
      </section>

      <section className="card">
        <div className="title-row">
          <h2 className="section-title">Minutes per week</h2>
          <ShareButton
            icon
            kind="visual"
            title="Cardio minutes per week"
            render={(theme, width, height, hide) => (
              <BarChart bars={bars} unit="min" goal={goal} labelEvery={2} theme={theme} width={width} height={Math.min(height, width * 0.6)} hideNumbers={hide} fontScale={2} />
            )}
          />
        </div>
        <BarChart bars={bars} unit="min" goal={goal} labelEvery={2} height={180} />
        <p className="muted small">The dashed line is your weekly goal.</p>
      </section>

      {sessions.length === 0 ? (
        <p className="empty">No cardio yet. Log a run, ride or row above, or add one to a workout.</p>
      ) : (
        activities.map((id) => <CardioActivity key={id} sessions={sessions.filter((s) => s.exercise_id === id)} />)
      )}
    </div>
  );
}

/** One activity: latest session against your usual pace, best pace, and pace/distance over time. */
export function CardioActivity({ sessions }: { sessions: CardioSession[] }) {
  const { unit } = usePrefs();
  const name = sessions[0]?.name ?? "";
  const last = sessions[sessions.length - 1];
  const rate = cardioRate(name, unit, last);
  const value = (s: CardioSession) => rate.value(s)!;
  const timed = sessions.filter((s) => rate.value(s) != null);
  const better = (a: number, b: number) => (rate.lowerIsFaster ? a < b : a > b);
  const best = timed.reduce<CardioSession | null>((b, s) => (!b || better(value(s), value(b)) ? s : b), null);
  const recent = timed.slice(-6, -1);
  const usual = recent.length ? recent.reduce((n, s) => n + value(s), 0) / recent.length : null;
  const lastV = rate.value(last);
  const diff = lastV != null && usual != null ? lastV - usual : null;
  const diffText =
    diff == null || Math.abs(diff) < rate.step
      ? null
      : rate.lowerIsFaster
        ? `${formatClock(Math.abs(diff))} ${diff < 0 ? "faster" : "slower"} than your usual`
        : `${diff > 0 ? "+" : "−"}${rate.text(Math.abs(diff))} ${rate.unit} vs your usual`;
  const sum = (f: (s: CardioSession) => number | null) => sessions.reduce((n, s) => n + (f(s) ?? 0), 0);
  const totals = cardioAmounts({ distance_m: sum((s) => s.distance_m), floors: sum((s) => s.floors), steps: sum((s) => s.steps) }, name, unit);
  const minutes = sum((s) => s.duration_s) / 60;

  return (
    <section className="card">
      <h2 className="section-title">{name}</h2>
      {last && (
        <p className="small">
          Last: <strong>{cardioText(last, name, unit)}</strong>
          {last.avg_hr ? ` · ♥ ${Math.round(last.avg_hr)}` : ""} <span className="muted">({formatDate(last.at)})</span>
          {diffText && (
            <>
              <br />
              <span className={diff != null && better(diff, 0) ? "success" : "muted"}>{diffText}</span>
            </>
          )}
        </p>
      )}
      <div className="stats-row small">
        <span>
          {sessions.length} session{sessions.length === 1 ? "" : "s"}
        </span>
        {totals.length > 0 && <span>{totals.join(" · ")} total</span>}
        <span>{Math.round(minutes)} min</span>
        {best && (
          <span>
            Best {rate.text(value(best))} {rate.unit} ({formatDate(best.at)})
          </span>
        )}
      </div>
      {timed.length >= 2 && (
        <TimeSeriesChart
          title={`${name}: ${rate.label.toLowerCase()}`}
          series={[{ id: "pace", label: rate.label, points: timed.map((s) => ({ t: parseLocal(s.at), v: value(s) })) }]}
          unit={rate.unit}
          yFormat={rate.text}
          height={180}
        />
      )}
      {timed.length >= 2 && rate.lowerIsFaster && <p className="muted small">Lower is faster.</p>}
    </section>
  );
}

/** The name of what's being logged; where the machine shows two (floors or steps), a menu to switch. */
export function MetricLabel({
  metrics,
  metric,
  onPick,
}: {
  metrics: CardioMetric[];
  metric: CardioMetric;
  onPick: (m: CardioMetric) => void;
}) {
  if (metrics.length === 1) return <>{metric.label}</>;
  return (
    <select
      className="metric-select"
      value={metric.label}
      aria-label="What to log"
      onChange={(e) => onPick(metrics.find((x) => x.label === e.target.value)!)}
    >
      {metrics.map((x) => (
        <option key={x.label}>{x.label}</option>
      ))}
    </select>
  );
}

/** Logs a session done outside a workout (a run outside, a class), as its own entry. */
function LogCardio({ watch, onSaved }: { watch: StopwatchState; onSaved: () => void }) {
  const { unit } = usePrefs();
  const [options, setOptions] = useState<ExerciseInfo[]>([]);
  const [f, setF] = useState({ exercise: 0, at: nowLocal().slice(0, 16).replace(" ", "T"), amount: "", time: "", hr: "", kcal: "", notes: "" });
  const [metric, setMetric] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api.listExercises(true), api.listExercises(false)]).then(([used, all]) => {
      const cardio = (xs: ExerciseInfo[]) => xs.filter((x) => x.kind === "distance_duration");
      const usedIds = new Set(cardio(used).map((x) => x.id));
      const list = [...cardio(used), ...cardio(all).filter((x) => !usedIds.has(x.id))];
      setOptions(list);
      // Back on the page while timing: the activity it was started for.
      if (list.length) setF((v) => ({ ...v, exercise: (list.find((x) => x.id === watch.target) ?? list[0]).id }));
    });
  }, []);
  const name = options.find((o) => o.id === f.exercise)?.name ?? "";
  const metrics = cardioMetrics(name, unit);
  const m = metrics[metric] ?? metrics[0];
  const amount = f.amount.trim() ? Number(f.amount) * m.factor : null;
  const secs = parseTime(f.time);
  const rate = cardioRateText({ [m.field]: amount, duration_s: secs }, name, unit);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setError(null);
    if (!f.exercise) return setError("Pick an activity.");
    if (amount != null && Number.isNaN(amount)) return setError(`${m.label} should be a number.`);
    // Saving stops a running timer.
    const timed = watch.stop();
    const at = timed ? timed.started_at_local.slice(0, 16) : f.at.replace("T", " ");
    const duration_s = timed?.duration_s ?? secs;
    if (amount == null && duration_s == null) return setError(`Enter ${m.label === "Watts" ? "a time" : "an amount or a time"}.`);
    if (m.field === "watts" && duration_s == null) return setError("Enter the time too.");
    try {
      await api.logCardio({
        exercise_id: f.exercise,
        at: `${at}:00`,
        distance_m: null,
        floors: null,
        steps: null,
        watts: null,
        [m.field]: m.field === "steps" && amount != null ? Math.round(amount) : amount,
        duration_s,
        avg_hr: f.hr ? Number(f.hr) : null,
        kcal: f.kcal ? Number(f.kcal) : null,
        notes: f.notes.trim() || null,
      });
      watch.clear();
      onSaved();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="cardio-log">
      <Stopwatch
        watch={watch}
        onStart={() => watch.start(f.exercise)}
        onStop={() => {
          const t = watch.stop();
          if (t) setF({ ...f, time: formatClock(t.duration_s), at: t.started_at_local.slice(0, 16).replace(" ", "T") });
        }}
      />
      <div className="form-grid">
        <label>
          Activity
          <select className="select" value={f.exercise} onChange={(e) => setF({ ...f, exercise: Number(e.target.value), amount: "" })}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          When
          <input className="input" type="datetime-local" value={f.at} onChange={set("at")} />
        </label>
        <label>
          <MetricLabel metrics={metrics} metric={m} onPick={(x) => setMetric(metrics.indexOf(x))} />
          <input className="input" inputMode="decimal" value={f.amount} onChange={set("amount")} aria-label={m.label} />
        </label>
        <label>
          Time
          <input className="input" inputMode="text" value={f.time} onChange={set("time")} placeholder="25:30" />
        </label>
        <label>
          Avg heart rate
          <input className="input" inputMode="numeric" value={f.hr} onChange={set("hr")} placeholder="optional" />
        </label>
        <label>
          Calories
          <input className="input" inputMode="numeric" value={f.kcal} onChange={set("kcal")} placeholder="optional" />
        </label>
      </div>
      <input className="input" value={f.notes} onChange={set("notes")} placeholder="Notes (route, how it felt…)" />
      <div className="row">
        <button className="button primary" onClick={save}>
          Save
        </button>
        {rate && <span className="muted small">{rate}</span>}
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
