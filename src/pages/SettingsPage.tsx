import { GETTING_STARTED_KEY } from "../components/GettingStarted";
import { useEffect, useState } from "react";
import { usePrefs, type Theme } from "../App";
import { api, type WeightUnit } from "../api";
import { ScaleSettings } from "../components/ScaleTools";
import { PdfReportCard, ReportCard } from "../components/ReportCard";
import { WearablesCard } from "../components/WearablesCard";
import { IS_ANDROID } from "../platform";
import { loadWeighInPlan, saveWeighInPlan, type WeighInPlan } from "../weighIn";
import { loadWorkoutReminderPlan, saveWorkoutReminderPlan, type WorkoutReminderPlan } from "../workoutReminder";

const WEEK: [number, string][] = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
];

/** Android 14+ only lets reminders come on time if the user allows it; shown until they do. */
function OnTimeReminders() {
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    if (!IS_ANDROID) return;
    const check = () => document.visibilityState === "visible" && api.exactAlarms(false).then(setAllowed);
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);
  if (allowed) return null;
  return (
    <div className="row">
      <span className="muted small">Android may deliver reminders up to an hour late.</span>
      <button className="button small" onClick={() => api.exactAlarms(true)}>
        Allow on-time reminders
      </button>
    </div>
  );
}

/** Weigh-in days and the reminder time for each. */
function WeighInDays() {
  const [plan, setPlan] = useState<WeighInPlan | null>(null);
  useEffect(() => {
    loadWeighInPlan().then(setPlan);
  }, []);
  if (!plan) return null;
  const save = (p: WeighInPlan) => {
    setPlan(p);
    saveWeighInPlan(p);
  };
  const setTime = (d: number, t: string | null) => save({ times: plan.times.map((x, i) => (i === d ? t : x)) });
  // A newly picked day starts at the time of the last day already picked.
  const usual = plan.times.filter((t) => t).pop() ?? "09:00";
  return (
    <section className="card">
      <h2 className="section-title">Weigh-in days</h2>
      <div className="segmented week-picker">
        {WEEK.map(([d, l]) => (
          <button key={d} className={plan.times[d] ? "active" : ""} onClick={() => setTime(d, plan.times[d] ? null : usual)}>
            {l}
          </button>
        ))}
      </div>
      {WEEK.filter(([d]) => plan.times[d]).map(([d, l]) => (
        <label key={d} className="row small">
          {l}: remind me at
          <input className="input" type="time" value={plan.times[d]!} onChange={(e) => e.target.value && setTime(d, e.target.value)} />
        </label>
      ))}
      <p className="muted small">
        {IS_ANDROID
          ? "A notification reminds you on these days, unless you've already logged a weight that day."
          : "The Workouts tab reminds you on these days. On Android you also get a notification."}
      </p>
      {plan.times.some((t) => t) && <OnTimeReminders />}
    </section>
  );
}

/** Notifications on scheduled days: training days and rest days with an optional activity. */
function WorkoutReminders() {
  const [plan, setPlan] = useState<WorkoutReminderPlan | null>(null);
  useEffect(() => {
    loadWorkoutReminderPlan().then(setPlan);
  }, []);
  if (!plan || !IS_ANDROID) return null;
  const save = (p: WorkoutReminderPlan) => {
    setPlan(p);
    saveWorkoutReminderPlan(p);
  };
  const row = (key: keyof WorkoutReminderPlan, label: string, fallback: string) => (
    <label className="row small">
      <input type="checkbox" checked={!!plan[key]} onChange={(e) => save({ ...plan, [key]: e.target.checked ? fallback : null })} />
      {label}
      {plan[key] && (
        <input className="input" type="time" value={plan[key]!} onChange={(e) => e.target.value && save({ ...plan, [key]: e.target.value })} />
      )}
    </label>
  );
  return (
    <section className="card">
      <h2 className="section-title">Workout reminders</h2>
      {row("planned", "Training days", "17:00")}
      {row("optional", "Rest days with an optional activity", "12:00")}
      <p className="muted small">From your schedule. No reminder on a day you've already started a workout.</p>
      {(plan.planned || plan.optional) && <OnTimeReminders />}
    </section>
  );
}

export default function SettingsPage() {
  const { unit, setUnit, theme, setTheme } = usePrefs();
  const [formula, setFormula] = useState("epley");
  const [secondary, setSecondary] = useState("0.5");
  const [warmups, setWarmups] = useState(false);
  useEffect(() => {
    api.getSetting("e1rm_formula").then((v) => v && setFormula(v));
    api.getSetting("secondary_set_weight").then((v) => v && setSecondary(v));
    api.getSetting("count_warmups").then((v) => setWarmups(v === "true"));
  }, []);
  const seg = <T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="segmented">
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? "active" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
  return (
    <div className="page narrow">
      <h1 className="page-title">Settings</h1>
      <section className="card">
        <h2 className="section-title">Plan</h2>
        <div className="export-list">
          <a className="start-row" href="#/plan/schedule">
            <span>Schedule & starter programs</span>
            <span className="muted">›</span>
          </a>
          <a className="start-row" href="#/plan/templates">
            <span>Templates</span>
            <span className="muted">›</span>
          </a>
          <a className="start-row" href="#/plan/phases">
            <span>Phases</span>
            <span className="muted">›</span>
          </a>
          <a className="start-row" href="#/plan/targets">
            <span>Weekly set targets</span>
            <span className="muted">›</span>
          </a>
        </div>
      </section>
      <WeighInDays />
      <ScaleSettings />
      <WorkoutReminders />
      <WearablesCard />
      <section className="card">
        <h2 className="section-title">Weight unit</h2>
        {seg<WeightUnit>(
          unit,
          [
            ["lb", "lb"],
            ["kg", "kg"],
          ],
          setUnit,
        )}
        <h2 className="section-title">Theme</h2>
        {seg<Theme>(
          theme,
          [
            ["system", "System"],
            ["light", "Light"],
            ["dark", "Dark"],
          ],
          setTheme,
        )}
      </section>
      <section className="card">
        <h2 className="section-title">Stats</h2>
        <div className="section-label">Estimated 1RM formula</div>
        {seg(
          formula,
          [
            ["epley", "Epley"],
            ["brzycki", "Brzycki"],
          ],
          (v) => {
            setFormula(v);
            api.setSetting("e1rm_formula", v);
          },
        )}
        <div className="section-label">A secondary muscle counts as</div>
        {seg(
          secondary,
          [
            ["0", "0"],
            ["0.25", "¼"],
            ["0.5", "½"],
            ["0.75", "¾"],
            ["1", "1"],
          ],
          (v) => {
            setSecondary(v);
            api.setSetting("secondary_set_weight", v);
          },
        )}
        <span className="muted small"> set (primary muscles always count 1; a minor muscle, one that only grips or braces, counts half of this)</span>
        <label className="check" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={warmups}
            onChange={(e) => {
              setWarmups(e.target.checked);
              api.setSetting("count_warmups", String(e.target.checked));
            }}
          />
          Count warm-up sets in stats and PRs
        </label>
      </section>
      <PdfReportCard />
      <ReportCard />
      <section className="card">
        <h2 className="section-title">Data</h2>
        <div className="export-list">
          <a className="start-row" href="#/data">
            <span>Import, export & backup</span>
            <span className="muted">›</span>
          </a>
          <a className="start-row" href="#/review">
            <span>Imported exercise names</span>
            <span className="muted">›</span>
          </a>
        </div>
      </section>
      <section className="card">
        <h2 className="section-title">About</h2>
        <p className="small">
          Version {__APP_VERSION__} (
          <a href={`https://github.com/nkuehnle/FitCodex/commit/${__GIT_COMMIT__.replace("-dirty", "")}`} target="_blank" rel="noreferrer">
            {__GIT_COMMIT__}
          </a>
          )
        </p>
        <p className="small">
          FitCodex keeps your data on this device. No account, no server.{" "}
          <a href="#/privacy">Privacy policy</a>
        </p>
        <p className="small muted">
          FitCodex is not a medical device and does not diagnose, treat, cure or prevent any medical condition. Ask a healthcare professional
          for medical advice.
        </p>
        <button
          className="button small"
          onClick={() => api.setSetting(GETTING_STARTED_KEY, "shown").then(() => (window.location.hash = "#/history"))}
        >
          Show the getting started guide
        </button>
        <p className="small muted">
          The exercise library includes exercises from{" "}
          <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noreferrer">
            free-exercise-db
          </a>
          , released into the public domain under the Unlicense. Muscle mappings for those exercises were generated automatically; you can
          edit any of them.{" "}
          <a href="https://github.com/nkuehnle/FitCodex#credits" target="_blank" rel="noreferrer">
            All data sources and credits
          </a>
        </p>
      </section>
    </div>
  );
}
