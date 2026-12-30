import { useEffect, useState } from "react";
import { formatClock, localTime } from "../format";

/** What a stopped timer records: the time on the clock, and when it ran (to match watch heart rate). */
export interface Timed {
  duration_s: number;
  started_at_local: string;
  ended_at_local: string;
}

interface Saved {
  /** When it was first started, and (while running) when the current run started. */
  first: number;
  run: number | null;
  /** Milliseconds from earlier runs. */
  before: number;
  /** What is being timed (a set, or an activity on the log form). */
  target: number;
}

/** A start/stop timer kept on the device under `key`, so it keeps running if the app is closed. */
export function useStopwatch(key: string) {
  const [saved, setSaved] = useState<Saved | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null") as Saved | number | null;
      // Older versions stored just the start time.
      return typeof v === "number" ? { first: v, run: v, before: 0, target: 0 } : v;
    } catch {
      return null;
    }
  });
  const [now, setNow] = useState(Date.now());
  const running = !!saved?.run;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);

  const save = (v: Saved | null) => {
    setSaved(v);
    setNow(Date.now());
    try {
      if (v) localStorage.setItem(key, JSON.stringify(v));
      else localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  };
  const elapsed = (s: Saved, at: number) => s.before + (s.run ? Math.max(0, at - s.run) : 0);

  return {
    running,
    stopped: !!saved && !running,
    target: saved?.target ?? null,
    seconds: saved ? elapsed(saved, now) / 1000 : 0,
    /** Starts, or carries on after a stop. */
    start: (target: number) => {
      const t = Date.now();
      save(saved ? { ...saved, run: t } : { first: t, run: t, before: 0, target });
    },
    stop: (): Timed | null => {
      if (!saved?.run) return null;
      const t = Date.now();
      const before = elapsed(saved, t);
      save({ ...saved, run: null, before });
      return { duration_s: Math.round(before / 1000), started_at_local: localTime(saved.first), ended_at_local: localTime(t) };
    },
    /** Started late (or early): moves the start back by `minutes`. */
    addMinutes: (minutes: number) => {
      if (!saved) return;
      const ms = Math.max(minutes * 60_000, -elapsed(saved, Date.now()));
      save({ ...saved, first: saved.first - ms, before: saved.before + ms });
    },
    clear: () => save(null),
  };
}

export type StopwatchState = ReturnType<typeof useStopwatch>;

export function Stopwatch({ watch, onStart, onStop }: { watch: StopwatchState; onStart: () => void; onStop: () => void }) {
  return (
    <div className="row small cardio-stopwatch">
      {watch.running ? (
        <>
          <strong className="elapsed">⏱ {formatClock(watch.seconds)}</strong>
          <button className="button small primary" onClick={onStop}>
            ■ Stop
          </button>
          <button className="button small" onClick={() => watch.addMinutes(-1)} aria-label="Take a minute off">
            −1 min
          </button>
          <button className="button small" onClick={() => watch.addMinutes(1)} aria-label="Add a minute">
            +1 min
          </button>
        </>
      ) : (
        <>
          <button className={watch.stopped ? "button small" : "button small primary"} onClick={onStart}>
            {watch.stopped ? "▶ Resume" : "▶ Start timer"}
          </button>
          {watch.stopped ? (
            <button className="link-btn small" onClick={watch.clear}>
              New timer
            </button>
          ) : (
            <span className="muted">or type the time</span>
          )}
        </>
      )}
    </div>
  );
}
