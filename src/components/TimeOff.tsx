import { useState } from "react";
import type { TimeOff } from "../api";
import { today } from "../charts/RangePicker";
import { formatDate, parseLocal } from "../format";
import { deleteTimeOff, endTimeOff, saveTimeOff, TIME_OFF_LABELS, useTimeOff } from "../timeOff";
import { Modal } from "./Modal";

const KINDS = Object.keys(TIME_OFF_LABELS) as TimeOff["kind"][];
export const newTimeOff = (): TimeOff => ({ id: null, kind: "sick", start_date: today(), end_date: null });

/** Mark or change a stretch of time off. */
export function TimeOffDialog({ initial, onClose }: { initial: TimeOff; onClose: () => void }) {
  const [t, setT] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const run = (p: Promise<unknown>) => p.then(onClose).catch((e) => setError(String(e)));
  return (
    <Modal title="Time off" onClose={onClose}>
      <div className="form">
        <div className="chips-row">
          {KINDS.map((k) => (
            <button key={k} className={t.kind === k ? "chip-btn active" : "chip-btn"} onClick={() => setT({ ...t, kind: k })}>
              {TIME_OFF_LABELS[k]}
            </button>
          ))}
        </div>
        <div className="form-row">
          <label>
            First day off
            <input type="date" value={t.start_date} onChange={(e) => e.target.value && setT({ ...t, start_date: e.target.value })} />
          </label>
          <label>
            Last day off
            <input type="date" value={t.end_date ?? ""} onChange={(e) => setT({ ...t, end_date: e.target.value || null })} />
          </label>
        </div>
        <p className="muted small">
          Leave the last day empty if you don't know yet. Your schedule and reminders pause, your streak waits, and after a week or more off
          your weights start a little lighter.
        </p>
        {error && <p className="error small">{error}</p>}
        <div className="row">
          <button className="button primary" onClick={() => run(saveTimeOff(t))}>
            Save
          </button>
          {t.id != null && (
            <button className="button danger" onClick={() => run(deleteTimeOff(t.id!))}>
              Delete
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** The Workouts tab while you're off. */
export function TimeOffNow({ t }: { t: TimeOff }) {
  const [editing, setEditing] = useState(false);
  const day = Math.round((parseLocal(today()).getTime() - parseLocal(t.start_date).getTime()) / 86_400_000) + 1;
  return (
    <div className="start-main">
      <div>
        <div className="muted small">
          Time off · day {day}
          {t.end_date && ` · until ${formatDate(t.end_date)}`}
        </div>
        <button className="link-title start-title" onClick={() => setEditing(true)}>
          {TIME_OFF_LABELS[t.kind]} ›
        </button>
      </div>
      <button className="button primary" onClick={() => endTimeOff(t, today())}>
        I'm back
      </button>
      {editing && <TimeOffDialog initial={t} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** All of it, to add to or correct (Plan → Phases). */
export function TimeOffList() {
  const list = useTimeOff();
  const [editing, setEditing] = useState<TimeOff | null>(null);
  return (
    <>
      <h2 className="section-title">Time off</h2>
      <p className="muted small">
        Sick, travelling, injured or a break: shaded grey on charts, and never counted as missed workouts or a plateau.
      </p>
      {[...list].reverse().map((t) => (
        <button key={t.id} className="start-row" onClick={() => setEditing(t)}>
          <span>{TIME_OFF_LABELS[t.kind]}</span>
          <span className="muted small">
            {formatDate(t.start_date)} – {t.end_date ? formatDate(t.end_date) : "now"}
          </span>
        </button>
      ))}
      <button className="button wide-btn" onClick={() => setEditing(newTimeOff())}>
        + Add time off
      </button>
      {editing && <TimeOffDialog initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
