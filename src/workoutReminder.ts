import { api } from "./api";
import { today } from "./charts/RangePicker";
import { minutesOf } from "./weighIn";

/** Reminder times ("HH:MM", null = off) for scheduled workout days and for rest days that have
 *  an optional activity. Kept in the settings table. */
export interface WorkoutReminderPlan {
  planned: string | null;
  optional: string | null;
}

export async function loadWorkoutReminderPlan(): Promise<WorkoutReminderPlan> {
  const [planned, optional] = await Promise.all(["workout_reminder_planned", "workout_reminder_optional"].map(api.getSetting));
  return { planned: planned || null, optional: optional || null };
}

export async function saveWorkoutReminderPlan(plan: WorkoutReminderPlan) {
  await api.setSetting("workout_reminder_planned", plan.planned ?? "");
  await api.setSetting("workout_reminder_optional", plan.optional ?? "");
  await syncWorkoutReminder(plan);
}

/** Days sent ahead (at least); the app sends them again every time it opens. */
const AHEAD_DAYS = 56;

/** Pushes the plan, laid over the active schedule, to the Android alarm. Call again when the
 *  schedule or your time off changes. */
export async function syncWorkoutReminder(plan?: WorkoutReminderPlan) {
  try {
    const p = plan ?? (await loadWorkoutReminderPlan());
    const [s, templates] = await Promise.all([api.activeSchedule(), api.listTemplates()]);
    const name = (id: number | null) => templates.find((t) => t.id === id)?.name ?? "Workout";
    // Whole cycles from today, so the alarm can go round again if the app isn't opened for long.
    const len = !s || s.kind === "weekly" ? 7 : s.cycle_length;
    const from = today();
    const ahead = s ? await api.plannedDays(from, len * Math.ceil(AHEAD_DAYS / len)) : [[null, null] as const];
    const days = ahead.map(([planned, optional]) => {
      if (planned !== null && p.planned)
        return { at: p.planned, title: `${name(planned)} today`, text: "Your scheduled workout. Start it in FitCodex." };
      if (planned === null && optional !== null && p.optional)
        return { at: p.optional, title: `Rest day: ${name(optional)}?`, text: "It's optional. Start it in FitCodex if you feel like it." };
      return { at: null, title: "", text: "" };
    });
    await api.dayReminder(
      "workout",
      from,
      days.map((d) => minutesOf(d.at)),
      days.map((d) => d.title),
      days.map((d) => d.text),
    );
  } catch {
    /* not on Android, or no schedule yet */
  }
}
