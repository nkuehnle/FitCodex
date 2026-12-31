// Typed wrappers around the Tauri commands in src-tauri/src/lib.rs.
// Types mirror the Rust structs in crates/core (serde field names).

import { invoke as tauriInvoke, type InvokeArgs } from "@tauri-apps/api/core";

/** On Android the page can load before the app has opened its database; wait for it and retry. */
async function invoke<T>(cmd: string, args?: InvokeArgs): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await tauriInvoke<T>(cmd, args);
    } catch (e) {
      if (attempt >= 50 || !String(e).includes("state not managed")) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

export type WeightUnit = "kg" | "lb";
export type DistanceUnit = "m" | "km" | "ft" | "mi";

export interface WorkoutPreview {
  workouts: number;
  sets: number;
  exercise_names: number;
  first: string | null;
  last: string | null;
  already_imported: number;
  weight_unit: WeightUnit | null;
  warnings: string[];
}

export interface ImportOutcome {
  inserted: number;
  skipped: number;
  inserted_sets: number;
}

export interface WorkoutImportResult {
  outcome: ImportOutcome;
  auto_mapped: number;
  needs_review: number;
}

export interface MeasurementPreview {
  entries: number;
  parts: string[];
  first: string | null;
  last: string | null;
  warnings: string[];
}

export interface BodyweightPreview {
  entries: number;
  first: string | null;
  last: string | null;
  weight_unit: WeightUnit;
  warnings: string[];
}

export interface NoteEra {
  note: string | null;
  from: string;
  to: string;
  sessions: number;
}

export interface MappingRule {
  id: number;
  from_date: string | null;
  to_date: string | null;
  exercise_slug: string;
  exercise_name: string;
  confidence: number | null;
  confirmed: boolean;
}

export interface SuggestionView {
  slug: string;
  name: string;
  equipment: string;
  confidence: number;
}

export interface NameReview {
  source_name: string;
  sessions: number;
  sets: number;
  first_date: string;
  last_date: string;
  note_eras: NoteEra[];
  rules: MappingRule[];
  suggestions: SuggestionView[];
  unmapped_sessions: number;
  needs_review: boolean;
}

export interface BestSet {
  floors: number | null;
  steps: number | null;
  watts: number | null;
  weight_kg: number | null;
  reps: number | null;
  distance_m: number | null;
  duration_s: number | null;
}

export interface CardExercise {
  name: string;
  superset: number | null;
  sets: number;
  best: BestSet | null;
}

export interface WorkoutCard {
  id: number;
  name: string;
  started_at_local: string;
  duration_s: number | null;
  sets: number;
  volume_kg: number;
  prs: number;
  exercises: CardExercise[];
}

export interface SetView {
  id: number;
  floors: number | null;
  steps: number | null;
  watts: number | null;
  max_hr: number | null;
  set_type: "normal" | "warmup" | "drop" | "failure";
  weight_kg: number | null;
  reps: number | null;
  rpe: number | null;
  distance_m: number | null;
  duration_s: number | null;
  rest_s: number | null;
  completed: boolean;
  avg_hr: number | null;
  kcal: number | null;
}

export interface ExerciseView {
  id: number;
  exercise_id: number | null;
  load_mode_override: "total" | "per_hand" | null;
  kind: string | null;
  next_intent: "up" | "hold" | "down" | null;
  elbow: number | null;
  knee: number | null;
  shoulder: number | null;
  target_sets: number | null;
  rep_min: number | null;
  rep_max: number | null;
  name: string;
  source_name: string;
  exercise_slug: string | null;
  equipment: string | null;
  load_mode: "total" | "per_hand";
  superset: number | null;
  notes: string | null;
  rest_s: number | null;
  sets: SetView[];
}

export interface WorkoutDetail {
  id: number;
  finished: boolean;
  template_id: number | null;
  rest_ends_at: string | null;
  rest_total_s: number | null;
  prs: PrView[];
  muscle_sets: [string, number][];
  name: string;
  started_at_local: string;
  tz_name: string | null;
  duration_s: number | null;
  notes: string | null;
  volume_kg: number;
  exercises: ExerciseView[];
  /** From a watch, when one recorded the workout. */
  avg_hr: number | null;
  max_hr: number | null;
}

/** Recovery numbers for one day; sleep is the night that ended that morning. */
export interface DayHealth {
  date: string;
  source: string;
  sleep_s: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
  steps: number | null;
}

/** Whether many lifts are down at once and the watch agrees (crates/core/src/fatigue.rs). */
export interface FatigueReport {
  level: "ok" | "watch" | "deload";
  /** One sentence; empty when level is "ok". */
  summary: string;
  lifts_down: number;
  lifts_tracked: number;
  /** Most down first; `change` is the last two weeks against the six before (−0.03 = 3 % down). */
  lifts: { exercise_id: number; name: string; change: number; down: boolean }[];
  recovery: { kind: "hrv" | "resting_hr" | "sleep"; off: boolean; detail: string }[];
}

/** What a watch / health app import added. */
export interface WearableSummary {
  weights: number;
  activities: number;
  workouts_hr: number;
  /** Timed cardio segments that got heart rate. */
  segments_hr?: number;
  /** Kinds of data that couldn't be read; everything else was synced. */
  errors?: string[];
  days: number;
  /** Body-composition scans added or filled in (smart scales' apps). */
  scans?: number;
  /** Weigh-ins held for checking (far from your recent weight: maybe someone else's). */
  held?: number;
}

export interface HealthConnectStatus {
  available: "yes" | "update" | "no";
  granted: number;
  total: number;
  synced_at: string | null;
  /** What the last sync couldn't read. */
  issue: string | null;
}

export interface Counts {
  workouts: number;
  sets: number;
  exercise_names: number;
  weigh_ins: number;
}

/** One cardio session (an exercise in a finished workout): totals over its segments. */
export interface CardioSession {
  floors: number | null;
  steps: number | null;
  watts: number | null;
  workout_id: number;
  exercise_id: number;
  name: string;
  at: string;
  distance_m: number | null;
  duration_s: number | null;
  avg_hr: number | null;
  kcal: number | null;
  segments: number;
}

export interface CardioEntry {
  floors: number | null;
  steps: number | null;
  watts: number | null;
  exercise_id: number;
  at: string;
  distance_m: number | null;
  duration_s: number | null;
  avg_hr: number | null;
  kcal: number | null;
  notes: string | null;
}

export interface PrView {
  /** Cardio kinds: distance, duration, floors and steps are session totals; pace is speed in m/s; watts an average. */
  kind: "e1rm" | "weight" | "volume" | "rep_max" | "reps" | "distance" | "duration" | "pace" | "floors" | "steps" | "watts";
  reps: number | null;
  value: number;
  previous: number | null;
  achieved_at: string;
  workout_id: number;
  exercise_id: number;
  exercise_name: string;
}

export interface PerHandSuspect {
  workout_exercise_id: number;
  workout_id: number;
  exercise_name: string;
  date: string;
  max_weight_kg: number;
  neighbor_median_kg: number;
}

export interface Muscle {
  id: string;
  name: string;
  group: string;
}
export interface MuscleGroup {
  id: string;
  name: string;
}

export interface ExerciseInfo {
  id: number;
  slug: string;
  name: string;
  aliases: string[];
  equipment: string | null;
  pattern: string | null;
  kind: string;
  load_mode: "total" | "per_hand";
  default_rest_s: number | null;
  setup_note: string | null;
  primary: string[];
  secondary: string[];
  /** Muscles that only grip, brace or hold still: half a secondary. */
  minor: string[];
  source: string;
  is_custom: boolean;
  user_modified: boolean;
  sessions: number;
  last_done: string | null;
}

export type ExerciseEdit = Pick<
  ExerciseInfo,
  "name" | "equipment" | "pattern" | "kind" | "load_mode" | "default_rest_s" | "setup_note" | "primary" | "secondary" | "minor"
>;

export interface SetBrief {
  set_type: string;
  weight_kg: number | null;
  reps: number | null;
  distance_m: number | null;
  duration_s: number | null;
  e1rm: number | null;
}

export interface ExerciseSession {
  workout_id: number;
  workout_name: string;
  at: string;
  sets: SetBrief[];
  best_e1rm: number | null;
  max_weight: number | null;
  volume_kg: number;
  total_reps: number;
  notes: string | null;
  prs: string[];
}

export interface RecordView {
  value: number;
  weight_kg: number | null;
  reps: number | null;
  at: string;
}

export interface RepMax {
  reps: number;
  weight_kg: number;
  at: string;
}

export interface ExerciseStats {
  exercise_id: number;
  name: string;
  sessions: ExerciseSession[];
  best_e1rm: RecordView | null;
  heaviest: RecordView | null;
  best_volume: RecordView | null;
  most_reps: RecordView | null;
  total_volume_kg: number;
  rep_maxes: RepMax[];
  reps_at_weight: RepMax[];
  prs: PrView[];
}

export interface MuscleStat {
  muscle_id: string;
  sets: number;
  volume_kg: number;
  exercises: [string, number][];
}

export interface WeekMuscleSets {
  week_start: string;
  muscle_id: string;
  sets: number;
  volume_kg: number;
}

/** One stretch of training for a muscle: its weekly sets and the strength change it came with (crates/core/src/response.rs). */
export interface ResponsePoint {
  start: string;
  end: string;
  sets_per_week: number;
  /** Against the stretch before: 0.02 = 2 % stronger. */
  change: number;
  exercises: number;
  goal: Goal | null;
}

export interface LastTrained {
  muscle_id: string;
  last_date: string | null;
  days_ago: number | null;
}

export interface PeriodCount {
  start: string;
  workouts: number;
}

export interface Streak {
  current_weeks: number;
  longest_weeks: number;
}

export interface WorkoutPoint {
  workout_id: number;
  name: string;
  at: string;
  duration_s: number | null;
  volume_kg: number;
  sets: number;
}

export interface DiscomfortPoint {
  at: string;
  exercise_id: number;
  exercise_name: string;
  elbow: number | null;
  knee: number | null;
  shoulder: number | null;
  max_weight_kg: number | null;
  volume_kg: number;
}

export interface PrevSet {
  floors: number | null;
  steps: number | null;
  watts: number | null;
  set_type: string;
  weight_kg: number | null;
  reps: number | null;
  distance_m: number | null;
  duration_s: number | null;
}

export interface Previous {
  workout_exercise_id: number;
  at: string | null;
  sets: PrevSet[];
  notes: string | null;
  next_intent: "up" | "hold" | "down" | null;
  /** "Add weight if you can, deload if you keep missing", with your last ↑/=/↓ rating first. */
  progression: { kind: "increase" | "decrease" | "deload" | "comeback"; weight_kg: number; scale: number; reason: string } | null;
  setup_note: string | null;
  primary: string[];
  secondary: string[];
}

export type StartFrom = { kind: "empty" } | { kind: "template"; template_id: number } | { kind: "repeat"; workout_id: number };

export interface SetUpdate {
  set_type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  distance_m?: number | null;
  duration_s?: number | null;
  rpe?: number | null;
  avg_hr?: number | null;
  kcal?: number | null;
  floors?: number | null;
  steps?: number | null;
  watts?: number | null;
  /** When a cardio segment was timed: the watch's heart rate is read over this. */
  started_at_local?: string;
  ended_at_local?: string;
  completed?: boolean;
}

export interface ExerciseUpdate {
  notes?: string | null;
  rest_s?: number | null;
  next_intent?: "up" | "hold" | "down" | null;
  elbow?: number | null;
  knee?: number | null;
  shoulder?: number | null;
  load_mode?: "total" | "per_hand" | null;
}

export interface WorkoutUpdate {
  name?: string;
  notes?: string | null;
  started_at_local?: string;
  duration_s?: number | null;
}

export interface TemplateExercise {
  exercise_id: number;
  name: string;
  superset: number | null;
  target_sets: number | null;
  rep_min: number | null;
  rep_max: number | null;
  rest_s: number | null;
  setup_note: string | null;
}

export interface Template {
  id: number | null;
  name: string;
  notes: string | null;
  color: string | null;
  exercises: TemplateExercise[];
  last_done?: string | null;
}

/** A change to one template that the routine review can make for you (see crates/core/src/optimizer.rs). */
export type RoutineFix =
  | { kind: "set_sets"; template_id: number; index: number; exercise_id: number; sets: number }
  | { kind: "swap"; template_id: number; index: number; exercise_id: number; to_exercise_id: number }
  | { kind: "add"; template_id: number; exercise_id: number; sets: number }
  | { kind: "move_first"; template_id: number; index: number; exercise_id: number };

export interface RoutineFinding {
  kind: "under_target" | "over_target" | "once_a_week" | "plateau" | "duplicate" | "late" | "joint";
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  muscle_id: string | null;
  exercise_id: number | null;
  template_id: number | null;
  fix_label: string | null;
  fix: RoutineFix | null;
}

export interface RoutineReview {
  /** Name of the active schedule; null when there isn't one. */
  schedule: string | null;
  findings: RoutineFinding[];
}

export interface Schedule {
  id: number | null;
  name: string;
  kind: "weekly" | "cycle";
  start_date: string;
  cycle_length: number;
  days: (number | null)[];
  /** Optional activity (a template) per rest day. */
  optional: (number | null)[];
}

export interface Suggested {
  template_id: number;
  reason: "today" | "missed" | "upcoming";
  planned_date: string;
}

export interface Suggestion {
  is_rest_day: boolean;
  done_today: boolean;
  items: Suggested[];
  next: Suggested | null;
  /** Template of today's optional rest-day activity, until it's done. */
  optional: number | null;
}

export interface MuscleTarget {
  muscle_id: string;
  min_sets: number;
  max_sets: number;
}

/** Days that aren't missed workouts. `end_date` is the last day off, null until you're back. */
export interface TimeOff {
  id: number | null;
  kind: "sick" | "travel" | "injured" | "break";
  start_date: string;
  end_date: string | null;
}

export interface TimeOffStatus {
  current: TimeOff | null;
  /** First workout still to come after a layoff: [days off, how much lighter the weights start]. */
  back: [number, number] | null;
}

export type Verdict = "clear" | "maybe" | "none";

export interface ScoredDay {
  workout_id: number;
  name: string;
  date: string;
  /** Against the days around it: 0.02 = lifts 2 % better. */
  score: number;
}

/** What good and bad training days had in common (see good_days.rs). */
export interface GoodDays {
  days: number;
  needed: number;
  good: number;
  bad: number;
  factors: { kind: string; good: number; bad: number; verdict: Verdict }[];
  order: { earlier: number; later: number; verdict: Verdict } | null;
  missing: string[];
  best: ScoredDay[];
  worst: ScoredDay[];
}

export interface YearTotals {
  workouts: number;
  days: number;
  duration_s: number;
  volume_kg: number;
  sets: number;
  reps: number;
}

export interface YearRecap {
  year: number;
  years: number[];
  totals: YearTotals;
  before: YearTotals | null;
  months: number[];
  /** All of the year before. */
  before_months: number[];
  /** Every day trained: [date, weight moved in kg]. */
  trained: [string, number][];
  off: string[];
  weekdays: number[];
  longest_streak: number;
  days_off: number;
  prs: number;
  /** The year's best set of each free-weight lift, highest percentile among competitive lifters first (up to 5). */
  strongest: {
    exercise_id: number;
    name: string;
    weight_kg: number;
    reps: number;
    date: string;
    percentile: number;
    /** The lowest and highest percentile the reference data can tell apart. */
    limits: [number, number];
    tier: string;
    rough: boolean;
  }[];
  strongest_missing: "profile" | "bodyweight" | null;
  improved: { exercise_id: number; name: string; change: number }[];
  favorites: [string, number][];
  muscles: [string, number][];
  cardio: { sessions: number; duration_s: number; distance_m: number; kinds: [string, number][]; months: number[] };
}

export interface Phase {
  id: number | null;
  name: string;
  lane: "program" | "nutrition";
  start_date: string;
  end_date: string | null;
  color: string | null;
  notes: string | null;
}

export interface ProposedPhase {
  name: string;
  start_date: string;
  end_date: string | null;
  workout_names: string[];
  usual_weekday: [string, number][];
}

export interface Program {
  id: string;
  name: string;
  description: string;
  days: (string | null)[];
  templates: Record<string, unknown[]>;
}

export interface WeighInRow {
  id: number;
  at: string;
  weight_kg: number;
  /** "manual", "strong", "inbody", or the scale or app it came from ("arboleaf", "garmin", …). */
  source: string;
}

export interface InBodyField {
  column: string;
  label: string;
  unit: string;
}

export interface InBodyScan {
  id: number | null;
  measured_at_local: string;
  values: Record<string, number>;
  device: string | null;
  notes: string | null;
  /** Device family (a scale profile id: "inbody", "arboleaf", …); "inbody" when missing. */
  source?: string | null;
}

export interface ScaleProfile {
  id: string;
  name: string;
  models: string[];
  notes: string | null;
  bluetooth: {
    protocol: string;
    names: string[];
    user_key: number;
    algorithm: number;
    slot: number;
    scrambled: boolean | null;
    result_ack: boolean;
    stored_records: boolean;
  } | null;
  health_connect_packages: string[];
  labels: Record<string, string[]>;
  field_notes: Record<string, string>;
  builtin: boolean;
}

export interface ScaleDevice {
  address: string;
  name: string;
  rssi: number;
  manufacturer: string;
  /** Advertised services (16-bit ones as 4 hex digits). */
  services?: string;
}

export interface ScalePump {
  state: "idle" | "connecting" | "ready" | "closed";
  error: string | null;
  live_weight_kg: number | null;
  stable: boolean;
  readings: InBodyScan[];
  /** Replay only: a live session holds these for checking (`held`). */
  stored: InBodyScan[];
  /** Weigh-ins the scale kept from before, now waiting under pendingWeighIns. */
  held: number;
  notes: string[];
}

/** A weigh-in that may be someone else's (shared scale or app), waiting for "That's me" / "Not me". */
export interface PendingWeighIn {
  id: number;
  scan: InBodyScan;
  reason: string;
}

export interface MergeSummary {
  inserted: number;
  merged: number;
  unchanged: number;
}

export interface CsvMapping {
  date_column: string;
  columns: Record<string, string>;
  mass_unit: WeightUnit;
  /** Scale profile the file's scans come from; InBody when missing. */
  source?: string | null;
}

export interface InBodyCsvPreview {
  headers: string[];
  mapping: CsvMapping;
  remembered: boolean;
  scans: InBodyScan[];
  errors: string[];
}

export interface LiftRow {
  name: string;
  per_hand: boolean;
  sets: number;
  first_kg: number | null;
  second_kg: number | null;
  best_kg: number;
  best_reps: number;
  prs: number;
}

/** Training, strength, nutrition and recovery numbers for a date range (PDF report). */
export interface ReportNumbers {
  weeks: number;
  workouts: number;
  sets: number;
  avg_duration_min: number | null;
  median_change: number | null;
  lifts: LiftRow[];
  intake_kcal: number | null;
  intake_days: number;
  protein_g: number | null;
  sleep_h: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
}

export interface DietDay {
  date: string;
  calories: number | null;
  protein_g: number | null;
  notes: string | null;
}

export interface EnergyPoint {
  date: string;
  trend_kg: number;
  balance_kcal: number | null;
  avg_intake_kcal: number | null;
  tdee_kcal: number | null;
}

export type Goal = "cut" | "maintain" | "gain";

export interface MuscleHealth {
  muscle_id: string;
  /** -1 (going badly) … 1 (going well); null without data. */
  score: number | null;
  signals: { kind: "volume" | "strength" | "size" | "lean_mass"; score: number; detail: string }[];
  /** Whether the muscle is likely growing, whatever the goal; null without evidence. */
  growth: MuscleGrowth | null;
}

export interface MuscleGrowth {
  verdict: "growing" | "holding" | "slipping";
  confidence: "high" | "medium" | "low";
  /** -1 (shrinking) … 1 (growing). */
  score: number;
  /** False when two outcomes (strength, tape, lean mass) point in opposite directions. */
  agree: boolean;
  evidence: { kind: "strength" | "size" | "lean_mass" | "volume" | "food"; lean: number; weight: number; outcome: boolean; detail: string }[];
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export interface BodyPart {
  id: string;
  label: string;
  unit: "cm" | "pct";
}

export interface MeasurementRow {
  id: number;
  at: string;
  part: string;
  value: number;
}

export interface RoutinePreview {
  name: string;
  description: string | null;
  templates: [string, number][];
  has_schedule: boolean;
  new_exercises: string[];
}

export interface BackupInfo {
  schema_version: number;
  workouts: number;
  last_workout: string | null;
  weigh_ins: number;
  inbody_scans: number;
}

/** Error code returned when a file has no unit information. */
export const MISSING_WEIGHT_UNIT = "MISSING_WEIGHT_UNIT";

/** Who a measurement is compared with (see crates/core/src/norms.rs). */
/** Which muscles and movements are strong or weak relative to the rest of you (crates/core/src/balance.rs). */
export interface StrengthBalance {
  /** Why there's nothing to compare: profile not set, no weigh-ins, or under three recent lifts with reference data. */
  missing: "profile" | "bodyweight" | "lifts" | null;
  /** Most behind first. `balance` is against the middle of all your lifts: −0.1 = 10 % behind. */
  lifts: { exercise_id: number; name: string; pattern: string | null; ratio: number; balance: number; percentile: number | null; rough: boolean }[];
  muscles: { muscle_id: string; balance: number; standing: "behind" | "even" | "ahead"; lifts: string[] }[];
  pairs: { a: string; b: string; a_balance: number; b_balance: number; a_lifts: number; b_lifts: number }[];
  /** `diff` is (right − left) ÷ their mean; tape values are cm, InBody values kg. */
  sides: { label: string; source: "tape" | "inbody"; left: number; right: number; diff: number; notable: boolean; date: string }[];
}

export interface NormWho {
  sex: "male" | "female";
  age: number;
  bodyweight_kg: number | null;
  /** Starts of the age groups to compare against instead of `age`; empty = your age. */
  ages: number[];
}

export interface NormReference {
  /** [percentile, value] points, ascending. */
  points: [number, number][];
  ranks: (number | null)[];
  /** [name, lowest value], ascending; lifts only. */
  tiers: [string, number][];
  tier_of: (number | null)[];
  population: string;
  source: string;
  /** Comparison group, mid-sentence ("powerlifting competitors"); empty for body measures. */
  title: string;
  /** "kg" or "reps" for lifts. */
  unit: string;
  /** How your exercise was converted to the reference lift. */
  conversion: string | null;
  /** The conversion is rough (fitted to community standards, not from a study). */
  rough: boolean;
}

export interface LiftGoal {
  exercise_id: number;
  target_kg: number;
  target_date: string | null;
  current_kg: number | null;
  projected: string | null;
  state: "reached" | "on_pace" | "behind" | "open";
}

export interface LiftStatus {
  exercise_id: number;
  name: string;
  state: "moving" | "flat" | "sliding" | "check";
  change: number;
  last_at: string;
  last_sets: [number, number][];
  rating: "up" | "hold" | "down" | null;
  suggestion: string | null;
  goal: LiftGoal | null;
}

export interface LiftsView {
  lifts: LiftStatus[];
  left_out: number;
}

export interface WeekShortfall {
  muscle_id: string;
  name: string;
  done: number;
  planned: number;
  target: number;
  short: number;
}

export interface PhaseSummary {
  id: number;
  name: string;
  lane: string;
  start_date: string;
  end_date: string | null;
  weeks: number;
  sessions_per_week: number;
  sets_per_week: number;
  median_change: number | null;
  lifts_compared: number;
  bodyweight_change_kg: number | null;
  overlaps: [string, number][];
}

export const api = {
  previewStrongWorkouts: (text: string, weightUnit?: WeightUnit) => invoke<WorkoutPreview>("preview_strong_workouts", { text, weightUnit }),
  importStrongWorkouts: (text: string, fileName: string, weightUnit?: WeightUnit) =>
    invoke<WorkoutImportResult>("import_strong_workouts", { text, fileName, weightUnit }),
  previewBodyweight: (text: string, weightUnit?: WeightUnit) => invoke<BodyweightPreview>("preview_bodyweight", { text, weightUnit }),
  importBodyweight: (text: string, fileName: string, weightUnit?: WeightUnit) =>
    invoke<ImportOutcome>("import_bodyweight", { text, fileName, weightUnit }),
  previewMeasurements: (text: string) => invoke<MeasurementPreview>("preview_measurements", { text }),
  importMeasurements: (text: string, fileName: string) => invoke<ImportOutcome>("import_measurements", { text, fileName }),
  nameReview: () => invoke<NameReview[]>("name_review"),
  setNameMapping: (sourceName: string, slug: string, fromDate?: string, toDate?: string) =>
    invoke<void>("set_name_mapping", { sourceName, slug, fromDate, toDate }),
  removeNameMapping: (ruleId: number) => invoke<void>("remove_name_mapping", { ruleId }),
  confirmNameMapping: (ruleId: number) => invoke<void>("confirm_name_mapping", { ruleId }),
  searchExercises: (query: string) => invoke<SuggestionView[]>("search_exercises", { query }),
  historyPage: (limit: number, before?: { time: string; id: number }) =>
    invoke<WorkoutCard[]>("history_page", { limit, beforeTime: before?.time, beforeId: before?.id }),
  /** [start time, duration in seconds (null while in progress), muscles trained] of every workout, oldest first. */
  workoutTimes: () => invoke<[string, number | null, string[]][]>("workout_times"),
  workoutDetail: (id: number) => invoke<WorkoutDetail | null>("workout_detail", { id }),
  counts: () => invoke<Counts>("counts"),
  getSetting: (key: string) => invoke<string | null>("get_setting", { key }),
  setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),
  /** Android only (no-op elsewhere): weigh-in reminder on weekdays 0 = Sunday … 6 = Saturday. */
  /** Android daily reminder repeating every `minutes.length` days from `from`: day i at
   *  `minutes[i]` past midnight (-1 for none), with that day's title and text. */
  dayReminder: (kind: "weigh_in" | "workout", from: string, minutes: number[], titles: string[], texts: string[]) =>
    invoke<void>("day_reminder", { kind, from, minutes, titles, texts }),
  /** Android only: the home-screen widget's numbers (a JSON WidgetSnapshot, see widget.ts). */
  widget: (json: string) => invoke<void>("home_widget", { json }),
  /** Android only: the widget button (or Health Connect privacy link) that opened the app, once (null when none). */
  takeWidgetAction: () => invoke<{ action: "start" | "weigh_in" | "privacy"; templateId: number } | null>("take_widget_action"),
  /** Android only: whether reminders can come on time; `open` shows the system screen to allow it. */
  exactAlarms: (open: boolean) => invoke<boolean>("exact_alarms", { open }),
  cardioSessions: () => invoke<CardioSession[]>("cardio_sessions"),
  logCardio: (entry: CardioEntry) => invoke<number>("log_cardio", { entry }),
  /** Android only: Health Connect (Garmin Connect, Fitbit, Oura, … write there). */
  healthConnectStatus: () => invoke<HealthConnectStatus>("health_connect_status"),
  healthConnectConnect: () => invoke<HealthConnectStatus>("health_connect_connect"),
  healthConnectOpen: () => invoke<void>("health_connect_open"),
  healthConnectSync: () => invoke<WearableSummary>("health_connect_sync"),
  /** A Garmin .fit file or a .zip of them, base64. */
  importFit: (data: string) => invoke<WearableSummary>("import_fit", { data }),
  dayHealth: () => invoke<DayHealth[]>("day_health"),
  fatigue: () => invoke<FatigueReport>("fatigue", { today: localToday() }),
  /** Automatic backup to Download/FitCodex (Android) if due, or now with `force`; returns where it went. */
  autoBackup: (force: boolean) => invoke<string | null>("auto_backup", { force }),
  /** Google Drive (Android, optional): ask for access; upload if on and due. */
  driveConnect: () => invoke<void>("drive_connect"),
  driveBackup: (force: boolean) => invoke<boolean>("drive_backup", { force }),

  perHandSuspects: () => invoke<PerHandSuspect[]>("per_hand_suspects"),
  setSessionLoadMode: (workoutExerciseId: number, mode: "total" | "per_hand" | null) =>
    invoke<void>("set_session_load_mode", { workoutExerciseId, mode }),
  deleteWorkout: (id: number) => invoke<void>("delete_workout", { id }),
  updateWorkout: (id: number, update: WorkoutUpdate) => invoke<void>("update_workout", { id, update }),
  rebuildPrs: () => invoke<number>("rebuild_prs"),

  activeWorkout: () => invoke<number | null>("active_workout"),
  startWorkout: (from: StartFrom) => invoke<number>("start_workout", { from }),
  addExercise: (workoutId: number, exerciseId: number) => invoke<number>("add_exercise", { workoutId, exerciseId }),
  removeExercise: (workoutExerciseId: number) => invoke<void>("remove_exercise", { workoutExerciseId }),
  swapExercise: (workoutExerciseId: number, exerciseId: number) => invoke<void>("swap_exercise", { workoutExerciseId, exerciseId }),
  reorderExercises: (workoutId: number, order: { workout_exercise_id: number; superset: number | null }[]) =>
    invoke<void>("reorder_exercises", { workoutId, order }),
  addSet: (workoutExerciseId: number) => invoke<number>("add_set", { workoutExerciseId }),
  removeSet: (setId: number) => invoke<void>("remove_set", { setId }),
  addWarmupSet: (workoutExerciseId: number) => invoke<number>("add_warmup_set", { workoutExerciseId }),
  setStickyNote: (exerciseId: number, note: string | null) => invoke<void>("set_sticky_note", { exerciseId, note }),
  updateSet: (setId: number, update: SetUpdate) => invoke<void>("update_set", { setId, update }),
  updateWorkoutExercise: (workoutExerciseId: number, update: ExerciseUpdate) =>
    invoke<void>("update_workout_exercise", { workoutExerciseId, update }),
  setRestTimer: (workoutId: number, endsAt: string | null, totalS: number | null) =>
    invoke<void>("set_rest_timer", { workoutId, endsAt, totalS }),
  /** Usual length in seconds of workouts like this one (null without enough history). */
  typicalDuration: (workoutId: number) => invoke<number | null>("typical_duration", { workoutId }),
  finishWorkout: (workoutId: number) => invoke<{ differs_from_template: boolean }>("finish_workout", { workoutId }),
  previousForWorkout: (workoutId: number) => invoke<Previous[]>("previous_for_workout", { workoutId }),
  updateTemplateFromWorkout: (workoutId: number) => invoke<void>("update_template_from_workout", { workoutId }),
  similarExercises: (exerciseId: number) => invoke<ExerciseInfo[]>("similar_exercises", { exerciseId }),

  muscles: () => invoke<{ groups: MuscleGroup[]; muscles: Muscle[] }>("muscles"),
  listExercises: (onlyUsed: boolean) => invoke<ExerciseInfo[]>("list_exercises", { onlyUsed }),
  exerciseInfo: (id: number) => invoke<ExerciseInfo | null>("exercise_info", { id }),
  updateExercise: (id: number, edit: ExerciseEdit) => invoke<void>("update_exercise", { id, edit }),
  createExercise: (edit: ExerciseEdit) => invoke<number>("create_exercise", { edit }),
  exerciseStats: (id: number) => invoke<ExerciseStats>("exercise_stats", { id }),
  muscleSets: (from?: string, to?: string) => invoke<MuscleStat[]>("muscle_sets", { from, to }),
  weeklyMuscleSets: (from?: string, to?: string) => invoke<WeekMuscleSets[]>("weekly_muscle_sets", { from, to }),
  volumeResponse: (muscleId: string) => invoke<ResponsePoint[]>("volume_response", { muscleId, today: localToday() }),
  lastTrained: (today: string) => invoke<LastTrained[]>("last_trained", { today }),
  workoutsPerPeriod: (monthly: boolean, today: string) => invoke<PeriodCount[]>("workouts_per_period", { monthly, today }),
  streak: (today: string) => invoke<Streak>("streak", { today }),
  workoutSeries: () => invoke<WorkoutPoint[]>("workout_series"),
  discomfortPoints: () => invoke<DiscomfortPoint[]>("discomfort_points"),

  listTemplates: () => invoke<Template[]>("list_templates"),
  saveTemplate: (template: Template) => invoke<number>("save_template", { template }),
  archiveTemplate: (id: number) => invoke<void>("archive_template", { id }),
  routineReview: () => invoke<RoutineReview>("routine_review", { today: localToday() }),
  /** Resolves to the template as it was before the change (save it again to undo). */
  applyRoutineFix: (fix: RoutineFix) => invoke<Template>("apply_routine_fix", { fix }),
  templateFromWorkout: (workoutId: number, name: string) =>
    invoke<{ template_id: number; uncertain_notes: [string, string][] }>("template_from_workout", { workoutId, name }),
  activeSchedule: () => invoke<Schedule | null>("active_schedule"),
  saveSchedule: (schedule: Schedule) => invoke<number>("save_schedule", { schedule }),
  suggestion: (today: string) => invoke<Suggestion | null>("suggestion", { today }),
  projectedWeeklySets: (edited?: Template) => invoke<[string, number][]>("projected_weekly_sets", { edited }),
  muscleTargets: () => invoke<MuscleTarget[]>("muscle_targets", { today: localToday() }),
  currentGoal: () =>
    invoke<{ goal: Goal | null; rate_pct: [number, number] | null; weekly_rate_kg: number | null; start_date: string | null }>(
      "current_goal",
      {
        today: localToday(),
      },
    ),
  progressHealth: () => invoke<MuscleHealth[]>("progress_health", { today: localToday() }),
  liftStatus: () => invoke<LiftsView>("lift_status", { today: localToday() }),
  dismissLift: (exerciseId: number) => invoke<void>("dismiss_lift", { exerciseId, today: localToday() }),
  weekProgress: () => invoke<WeekShortfall[]>("week_progress", { today: localToday() }),
  liftGoal: (exerciseId: number) => invoke<LiftGoal | null>("lift_goal", { exerciseId, today: localToday() }),
  setLiftGoal: (exerciseId: number, targetKg: number, targetDate: string | null) => invoke<void>("set_lift_goal", { exerciseId, targetKg, targetDate }),
  deleteLiftGoal: (exerciseId: number) => invoke<void>("delete_lift_goal", { exerciseId }),
  phaseCompare: (a: number, b: number) => invoke<[PhaseSummary, PhaseSummary]>("phase_compare", { a, b, today: localToday() }),
  goalHistory: () =>
    invoke<{ phase_id: number; goal: Goal; start_date: string; end_date: string | null; weekly_rate_kg: number | null }[]>("goal_history"),
  setGoal: (goal: Goal, start?: string, weeklyRateKg?: number | null) =>
    invoke<void>("set_goal", { goal, start: start ?? localToday(), weeklyRateKg: weeklyRateKg ?? null }),
  /** Changes a goal stretch's dates and weekly target; overlapped neighbors are trimmed. `end` null = ongoing. */
  editGoal: (phaseId: number, start: string, end: string | null, weeklyRateKg: number | null) =>
    invoke<void>("edit_goal", { phaseId, start, end, weeklyRateKg }),
  setMuscleTarget: (muscleId: string, minSets: number, maxSets: number) =>
    invoke<void>("set_muscle_target", { muscleId, minSets, maxSets }),
  /** [workout, optional activity] planned on each of `days` days from `from`. */
  plannedDays: (from: string, days: number) => invoke<[number | null, number | null][]>("planned_days", { from, days }),
  listTimeOff: () => invoke<TimeOff[]>("list_time_off"),
  saveTimeOff: (timeOff: TimeOff) => invoke<number>("save_time_off", { timeOff }),
  deleteTimeOff: (id: number) => invoke<void>("delete_time_off", { id }),
  timeOffStatus: () => invoke<TimeOffStatus>("time_off_status", { today: localToday() }),
  goodDays: () => invoke<GoodDays>("good_days", { today: localToday() }),
  yearRecap: (year: number) => invoke<YearRecap>("year_recap", { year, today: localToday() }),
  listPhases: () => invoke<Phase[]>("list_phases"),
  savePhase: (phase: Phase) => invoke<number>("save_phase", { phase }),
  deletePhase: (id: number) => invoke<void>("delete_phase", { id }),
  proposeFromHistory: () => invoke<{ phases: ProposedPhase[] }>("propose_from_history"),
  applyHistoryProposal: (proposal: { phases: ProposedPhase[] }, start: string) =>
    invoke<[string, string][]>("apply_history_proposal", { proposal, start }),
  programs: () => invoke<Program[]>("programs"),
  /** `weekdays`: 0 = Monday; leave out for the program's own days. */
  installProgram: (programId: string, start: string, weekdays?: number[]) =>
    invoke<number[]>("install_program", { programId, start, weekdays }),
  /** A routine file for one template, or for the active schedule without an id. */
  routineText: (templateId?: number) => invoke<string>("routine_text", { templateId: templateId ?? null }),
  routineResources: () => invoke<string>("routine_resources"),
  previewRoutine: (text: string) => invoke<RoutinePreview>("preview_routine", { text }),
  importRoutine: (text: string, activate: boolean, start: string) => invoke<number[]>("import_routine", { text, activate, start }),

  weighIns: (includeInbody: boolean) => invoke<WeighInRow[]>("weigh_ins", { includeInbody }),
  addWeighIn: (at: string, weightKg: number) => invoke<number>("add_weigh_in", { at, weightKg }),
  deleteWeighIn: (id: number) => invoke<void>("delete_weigh_in", { id }),
  updateWeighIn: (id: number, at: string, weightKg: number) => invoke<void>("update_weigh_in", { id, at, weightKg }),
  updateMeasurement: (id: number, at: string, value: number) => invoke<void>("update_measurement", { id, at, value }),
  inbodyFields: () => invoke<InBodyField[]>("inbody_fields"),
  inbodyScans: () => invoke<InBodyScan[]>("inbody_scans"),
  /** Scans from the one source analyses use (body fat trends, balance, reports). */
  analysisScans: () => invoke<InBodyScan[]>("analysis_scans"),
  scaleProfiles: () => invoke<ScaleProfile[]>("scale_profiles"),
  saveScaleProfile: (json: string) => invoke<ScaleProfile>("save_scale_profile", { json }),
  deleteScaleProfile: (id: string) => invoke<void>("delete_scale_profile", { id }),
  mergeBodyCompScans: (scans: InBodyScan[]) => invoke<MergeSummary>("merge_body_comp_scans", { scans }),
  pendingWeighIns: () => invoke<PendingWeighIn[]>("pending_weigh_ins"),
  /** `mine` saves it; otherwise it's dropped and never offered again. */
  resolvePendingWeighIn: (id: number, mine: boolean) => invoke<void>("resolve_pending_weigh_in", { id, mine }),
  /** Why a weigh-in might not be yours (far from your recent weight), or null. */
  weighInDoubt: (at: string, weightKg: number) => invoke<string | null>("weigh_in_doubt", { at, weightKg }),
  /** On-device OCR of a scale app screenshot with a profile's labels; masses in kg. */
  readBodyCompScreenshot: (data: string, profile: string, massUnit: "kg" | "lb") =>
    invoke<{ measured_at: string | null; values: Record<string, number>; doubtful: string[]; text: string[] }>(
      "read_body_comp_screenshot",
      { data, profile, massUnit },
    ),
  scaleBleScan: (profile: string, address?: string | null) =>
    invoke<{ devices: ScaleDevice[]; others?: ScaleDevice[] }>("scale_ble_scan", { profile, address: address ?? null }),
  scaleBleConnect: (profile: string, address: string, massUnit: "kg" | "lb") =>
    invoke<void>("scale_ble_connect", { profile, address, massUnit }),
  scaleBlePump: () => invoke<ScalePump>("scale_ble_pump"),
  scaleBleDisconnect: () => invoke<void>("scale_ble_disconnect"),
  scaleBleLog: () => invoke<string>("scale_ble_log"),
  scaleBleReplay: (profile: string, log: string, massUnit: "kg" | "lb") =>
    invoke<ScalePump>("scale_ble_replay", { profile, log, massUnit }),
  normReference: (metric: string, who: NormWho, values: number[]) =>
    invoke<NormReference | null>("norm_reference", { metric, who, values }),
  /** Estimated 1RMs (kg) and most reps, oldest first. */
  exerciseComparison: (slug: string, who: NormWho, weight: number[], reps: number[]) =>
    invoke<NormReference[]>("exercise_comparison", { slug, who, weight, reps }),
  comparableExercises: (slugs: string[]) => invoke<string[]>("comparable_exercises", { slugs }),
  strengthBalance: () => invoke<StrengthBalance>("strength_balance", { today: localToday() }),
  /** On-device OCR of an InBody 580 result sheet image (base64); values in storage units. */
  readInbodyImage: (data: string, massUnit: "kg" | "lb") =>
    invoke<{ measured_at: string | null; values: Record<string, number>; doubtful: string[]; mass_unit: "kg" | "lb" | null }>(
      "read_inbody_image",
      { data, massUnit },
    ),
  saveInbodyScan: (scan: InBodyScan) => invoke<number>("save_inbody_scan", { scan }),
  deleteInbodyScan: (id: number) => invoke<void>("delete_inbody_scan", { id }),
  previewInbodyCsv: (text: string, mapping?: CsvMapping) => invoke<InBodyCsvPreview>("preview_inbody_csv", { text, mapping }),
  importInbodyCsv: (text: string, mapping: CsvMapping) => invoke<number>("import_inbody_csv", { text, mapping }),
  dietDays: () => invoke<DietDay[]>("diet_days"),
  saveDietDay: (day: DietDay) => invoke<void>("save_diet_day", { day }),
  energyBalance: (windowDays: number) => invoke<EnergyPoint[]>("energy_balance", { windowDays }),

  bodyParts: () => invoke<BodyPart[]>("body_parts"),
  measurements: (part?: string) => invoke<MeasurementRow[]>("measurements", { part }),
  addMeasurement: (at: string, part: string, value: number) => invoke<number>("add_measurement", { at, part, value }),
  deleteMeasurement: (id: number) => invoke<void>("delete_measurement", { id }),

  exportFile: (kind: "strong" | "bodyweight" | "inbody" | "diet" | "measurements" | "json", path: string) =>
    invoke<void>("export_file", { kind, path }),
  backupTo: (path: string) => invoke<BackupInfo>("backup_to", { path }),
  inspectBackup: (path: string) => invoke<BackupInfo>("inspect_backup", { path }),
  /** Saves a safety copy of this device's data first and returns where it went. */
  restoreFrom: (path: string) => invoke<string>("restore_from", { path }),
  saveText: (path: string, text: string) => invoke<void>("save_text", { path, text }),
  shareText: (name: string, mime: string, text: string) => invoke<void>("share_text", { name, mime, text }),
  copyText: (text: string) => invoke<void>("copy_text", { text }),
  pasteText: () => invoke<string>("paste_text"),
  reportNumbers: (from: string, to: string) => invoke<ReportNumbers>("report_numbers", { from, to }),
  /** Shares a PDF (base64); with `toDownloads`, saves it to Downloads/FitCodex and returns where. */
  sharePdf: (name: string, data: string, toDownloads: boolean) => invoke<string | null>("share_pdf", { name, data, toDownloads }),
  progressReport: (weeks: number, includeBody: boolean) => invoke<string>("progress_report", { weeks, includeBody }),
  dbInfo: () => invoke<BackupInfo>("db_info"),
  saveBase64: (path: string, data: string) => invoke<void>("save_base64", { path, data }),
  copyPng: (data: string) => invoke<void>("copy_png", { data }),
  /** Android: opens the share sheet, or with toDownloads saves to Downloads/FitCodex and returns where. */
  shareExport: (kind: "strong" | "bodyweight" | "inbody" | "diet" | "measurements" | "json", toDownloads: boolean) =>
    invoke<string | null>("share_export", { kind, toDownloads }),
  shareBackup: (toDownloads: boolean) => invoke<[BackupInfo, string | null]>("share_backup", { toDownloads }),
  sharePng: (name: string, data: string) => invoke<void>("share_png", { name, data }),
  savePngToPhotos: (name: string, data: string) => invoke<void>("save_png_to_photos", { name, data }),
  stageBackup: (data: string) => invoke<{ path: string; info: BackupInfo }>("stage_backup", { data }),
};
