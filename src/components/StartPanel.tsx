import { useEffect, useState } from "react";
import { api, type StartFrom, type Suggestion, type Template, type TimeOffStatus, type WeekShortfall } from "../api";
import { navigate } from "../App";
import { today } from "../charts/RangePicker";
import { templateColor, useChartTheme } from "../charts/theme";
import { parseLocal } from "../format";
import { useTimeOff } from "../timeOff";
import { newTimeOff, TimeOffDialog, TimeOffNow } from "./TimeOff";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const sets = (n: number) => String(Math.round(n * 10) / 10);
const dayName = (iso: string) => DAYS[(parseLocal(iso).getDay() + 6) % 7];

/** Top of the Workouts tab: resume, or start the suggested workout in one tap. */
export function StartPanel() {
  const theme = useChartTheme();
  const [active, setActive] = useState<number | null | undefined>(undefined);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [short, setShort] = useState<WeekShortfall[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timeOff = useTimeOff();
  const [off, setOff] = useState<TimeOffStatus | null>(null);
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    api.activeWorkout().then(setActive);
    api.listTemplates().then(setTemplates);
  }, []);
  // These follow your time off.
  useEffect(() => {
    api.weekProgress().then(setShort);
    api.suggestion(today()).then(setSuggestion);
    api.timeOffStatus().then(setOff);
  }, [timeOff]);

  async function start(from: StartFrom) {
    setError(null);
    try {
      await api.startWorkout(from);
      navigate("/workout");
    } catch (e) {
      setError(String(e));
    }
  }

  if (active === undefined) return null;
  if (active)
    return (
      <button className="card start-panel resume" onClick={() => navigate("/workout")}>
        <span className="muted small">In progress</span>
        <span className="start-title">Resume workout ›</span>
      </button>
    );

  const tpl = (id: number) => templates.find((t) => t.id === id);
  const items = suggestion?.items.filter((i) => tpl(i.template_id)) ?? [];
  const top = items[0];
  const next = !top && suggestion?.next && tpl(suggestion.next.template_id) ? suggestion.next : null;
  const main = top ?? next;
  const mainTpl = off?.current ? undefined : main && tpl(main.template_id);
  const optional = suggestion?.optional != null ? tpl(suggestion.optional) : undefined;
  const label = !main
    ? null
    : main.reason === "missed"
      ? `Missed on ${dayName(main.planned_date)}`
      : main.reason === "today"
        ? "Today"
        : `${suggestion?.done_today ? "Done for today · " : "Rest day · "}next on ${dayName(main.planned_date)}`;

  return (
    <section className="card start-panel" style={mainTpl ? { borderColor: templateColor(mainTpl.color, theme) } : undefined}>
      {off?.current ? (
        <TimeOffNow t={off.current} />
      ) : mainTpl ? (
        <div className="start-main">
          <div>
            <div className="muted small">{label}</div>
            <div className="start-title">{mainTpl.name}</div>
          </div>
          <button className="button primary" onClick={() => start({ kind: "template", template_id: mainTpl.id! })}>
            Start
          </button>
        </div>
      ) : (
        <div className="start-main">
          <div className="muted small">No schedule yet. Open any past workout and tap “Perform again”, or start empty.</div>
          <button className="button primary" onClick={() => start({ kind: "empty" })}>
            Start empty
          </button>
        </div>
      )}
      {off?.back && (
        <p className="small">
          Welcome back. After {off.back[0]} days off, suggested weights start about {Math.round(off.back[1] * 100)}% lighter.
        </p>
      )}
      {optional && (
        <button className="start-row" onClick={() => start({ kind: "template", template_id: optional.id! })}>
          <span>
            {optional.name} <span className="muted small">· optional today</span>
          </span>
          <span className="muted">Start ›</span>
        </button>
      )}
      {short[0] && (
        <a className="start-finish small" href="#/stats">
          {short[0].name}: {sets(short[0].done)} of {sets(short[0].target)} sets, {sets(short[0].planned)} planned.{" "}
          <strong>{sets(Math.ceil(short[0].short))} short.</strong>
          {short.length > 1 && ` +${short.length - 1} more`}
        </a>
      )}
      <details className="start-more">
        <summary className="small">Something else</summary>
        {items.slice(1).map((s) => (
          <button key={`s${s.template_id}`} className="start-row" onClick={() => start({ kind: "template", template_id: s.template_id })}>
            <span>
              {tpl(s.template_id)!.name} <span className="muted small">· missed {dayName(s.planned_date)}</span>
            </span>
            <span className="muted">Start ›</span>
          </button>
        ))}
        {templates
          .filter((t) => t.id !== mainTpl?.id && !items.slice(1).some((i) => i.template_id === t.id))
          .map((t, i) => (
            <button key={t.id} className="start-row" onClick={() => start({ kind: "template", template_id: t.id! })}>
              <span>
                <i className="dot" style={{ background: templateColor(t.color, theme, i), marginRight: 8 }} />
                {t.name}
              </span>
              <span className="muted">Start ›</span>
            </button>
          ))}
        <a className="start-row" href="#/cardio/log">
          <span>Log cardio (run, ride, row…)</span>
          <span className="muted">›</span>
        </a>
        <button className="start-row" onClick={() => start({ kind: "empty" })}>
          <span>Empty workout</span>
          <span className="muted">Start ›</span>
        </button>
        {!off?.current && (
          <button className="start-row" onClick={() => setMarking(true)}>
            <span>Sick, travelling or taking a break?</span>
            <span className="muted">›</span>
          </button>
        )}
        <a className="start-row" href="#/plan/schedule">
          <span>Edit plan & schedule</span>
          <span className="muted">›</span>
        </a>
      </details>
      {error && <p className="error small">{error}</p>}
      {marking && <TimeOffDialog initial={newTimeOff()} onClose={() => setMarking(false)} />}
    </section>
  );
}
