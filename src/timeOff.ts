import { useEffect, useState } from "react";
import { api, type TimeOff } from "./api";
import type { Band } from "./charts/TimeSeriesChart";
import { isoDate } from "./charts/RangePicker";
import { parseLocal } from "./format";
import { refreshWidget } from "./widget";
import { syncWorkoutReminder } from "./workoutReminder";

export const TIME_OFF_LABELS: Record<TimeOff["kind"], string> = { sick: "Sick", travel: "Travelling", injured: "Injured", break: "Break" };

export const addDays = (iso: string, n: number) => {
  const d = parseLocal(iso);
  return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

export const isOff = (list: TimeOff[], day: string) => list.some((t) => t.start_date <= day && (t.end_date == null || t.end_date >= day));

const CHANGED = "time-off-changed";
let loaded: Promise<TimeOff[]> | null = null;

/** Every stretch of time off, oldest first; loaded once and again when one changes. */
export function useTimeOff(): TimeOff[] {
  const [list, setList] = useState<TimeOff[]>([]);
  useEffect(() => {
    const load = () => (loaded ??= api.listTimeOff()).then((l) => setList(l ?? [])).catch(() => (loaded = null));
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, []);
  return list;
}

/** Call after any change: charts, the Workouts tab, reminders and the widget all follow it. */
function changed() {
  loaded = null;
  window.dispatchEvent(new Event(CHANGED));
  syncWorkoutReminder();
  refreshWidget();
}

export const saveTimeOff = (t: TimeOff) => api.saveTimeOff(t).then(changed);
export const deleteTimeOff = (id: number) => api.deleteTimeOff(id).then(changed);

/** Back today: yesterday was the last day off (nothing to keep if it only started today). */
export const endTimeOff = (t: TimeOff, today: string) =>
  t.start_date >= today ? deleteTimeOff(t.id!) : saveTimeOff({ ...t, end_date: addDays(today, -1) });

/** Time off as grey chart bands, where it touches the drawn data. */
export function offBands(list: TimeOff[], from: number, to: number): Band[] {
  return list
    .map((t) => ({
      start: parseLocal(t.start_date),
      // Through the end of the last day.
      end: t.end_date ? parseLocal(addDays(t.end_date, 1)) : null,
      label: "Time off",
      lane: "off" as const,
    }))
    .filter((b) => b.start.getTime() <= to && (b.end == null || b.end.getTime() >= from));
}
