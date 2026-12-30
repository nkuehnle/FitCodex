import { ask } from "../components/Modal";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { api, type ExerciseView, type Muscle, type PrevSet, type Previous, type SetView, type WorkoutDetail } from "../api";
import { navigate, usePrefs } from "../App";
import { ExercisePicker } from "../components/ExercisePicker";
import { Modal } from "../components/Modal";
import { ReorderDialog, useHoldToDrag, type Grab } from "../components/ReorderDialog";
import { Stopwatch, useStopwatch, type Timed } from "../components/Stopwatch";
import { MetricLabel } from "./CardioPage";
import { RestTimer, useRestTimer } from "../components/RestTimer";
import { clearNudges, useWorkoutNudges } from "../nudges";
import { cardioMetrics, cardioRateText, parseTime, type CardioMetric, type CardioValues } from "../cardio";
import { addToSuperset, blocks, missedSets, removeFromSuperset, rounds, workingRounds } from "../supersets";
import { useStored } from "../useStored";
import { EQUIPMENT_LABELS, formatClock, formatWeight, parseLocal, setLabel, toUnit } from "../format";

const KG_PER_LB = 0.45359237;

/** Live workout (`mode="live"`) or editing a finished workout from history (`mode="edit"`). */
export default function WorkoutPage({ id, mode }: { id: number; mode: "live" | "edit" }) {
  const [w, setW] = useState<WorkoutDetail | null>(null);
  const [prev, setPrev] = useState<Map<number, Previous>>(new Map());
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [picker, setPicker] = useState<{ kind: "add" } | { kind: "swap"; we: ExerciseView } | null>(null);
  const [reordering, setReordering] = useState<{ grab?: Grab } | null>(null);
  const [supersetting, setSupersetting] = useState<ExerciseView | null>(null);
  const [paired, setPaired] = useStored<boolean>("superset-paired", true);
  const holdRef = useHoldToDrag((grab) => setReordering({ grab }));
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const d = await api.workoutDetail(id);
    setW(d);
    const p = await api.previousForWorkout(id);
    setPrev(new Map(p.map((x) => [x.workout_exercise_id, x])));
  }, [id]);

  useEffect(() => {
    reload();
    api.muscles().then((m) => setMuscles(m.muscles));
  }, [reload]);

  const timer = useRestTimer(mode === "live" ? w : null);
  const nudges = useWorkoutNudges(mode === "live" ? w : null, timer.endsAt, w ? parseLocal(w.started_at_local).getTime() : 0);
  // The sets whose completion started the running rest: un-ticking one cancels the rest.
  const restSets = useRef<number[]>([]);

  const run = (f: () => Promise<unknown>) =>
    f()
      .then(reload)
      .catch((e) => setError(String(e)));

  if (!w) return <p className="muted page">Loading…</p>;
  if (mode === "live" && w.finished) {
    navigate(`/history/${w.id}`);
    return null;
  }

  async function finish() {
    const open = w!.exercises.flatMap((e) => e.sets).filter((s) => !s.completed).length;
    const done = w!.exercises.flatMap((e) => e.sets).filter((s) => s.completed).length;
    if (done === 0) {
      if (await ask("No sets are logged. Discard this workout?")) {
        await api.deleteWorkout(w!.id);
        navigate("/today");
      }
      return;
    }
    if (open > 0) {
      const names = w!.exercises.flatMap((e) => e.sets.flatMap((s, i) => (s.completed ? [] : [`${e.name} · set ${i + 1}`])));
      const list = names.slice(0, 4).join("\n") + (names.length > 4 ? `\n…and ${names.length - 4} more` : "");
      const text = `${open} set${open > 1 ? "s aren't" : " isn't"} ticked:\n${list}\n\nDid you do ${open > 1 ? "them" : "it"}? Go back and tick ${open > 1 ? "them" : "it"}, or finish and ${open > 1 ? "they're" : "it's"} dropped.`;
      if (!(await ask(text, { ok: "Finish anyway", cancel: "Go back" }))) {
        document.querySelector('.workout-page tr[class^="set-"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    const r = await api.finishWorkout(w!.id);
    timer.clear();
    clearNudges();
    api.autoBackup(false).catch(() => {}); // a failure is recorded and shown on the Workouts tab
    api.driveBackup(false).catch(() => {});
    if (r.differs_from_template && (await ask(`Update the “${w!.name}” template with today's exercises, order, sets and rest times?`))) {
      await api.updateTemplateFromWorkout(w!.id);
    }
    navigate(`/history/${w!.id}/summary`);
  }

  async function discard() {
    if (!(await ask("Cancel this workout? Logged sets will be deleted."))) return;
    timer.clear();
    clearNudges();
    await api.deleteWorkout(w!.id);
    navigate("/today");
  }

  async function doneEditing() {
    await api.rebuildPrs();
    navigate(`/history/${w!.id}`);
  }

  const free = (e: ExerciseView) => w.exercises.filter((x) => x.superset === null && x.id !== e.id);

  /** Sets of one exercise, or a round of a superset, were ticked or unticked together. */
  function onTicked(group: ExerciseView[], setIds: number[], done: boolean, rest: number) {
    setError(null);
    if (mode !== "live") return;
    nudges.ticked();
    if (!done) {
      if (setIds.some((id) => restSets.current.includes(id)) && timer.endsAt) timer.stop();
      return;
    }
    // In a superset you go straight to the partner; the shared rest starts once every exercise
    // has done this round.
    if (group.length > 1) {
      const round = rounds(group).find((r) => r.some((x) => setIds.includes(x.s.id)));
      if (round?.some((x) => !x.s.completed && !setIds.includes(x.s.id))) return;
      rest = Math.max(...group.map((x) => x.rest_s ?? 0));
    }
    if (rest > 0) {
      restSets.current = setIds;
      timer.start(rest, nextSetLabel(w!, setIds));
    }
  }

  return (
    <div className="page workout-page">
      <header className="workout-head">
        <div className="workout-title-row">
          <input
            className="title-input"
            defaultValue={w.name}
            aria-label="Workout name"
            onBlur={(e) =>
              e.target.value.trim() && e.target.value !== w.name && run(() => api.updateWorkout(w.id, { name: e.target.value }))
            }
          />
          {mode === "live" ? (
            <button className="button primary" onClick={finish}>
              Finish
            </button>
          ) : (
            <button className="button primary" onClick={doneEditing}>
              Done
            </button>
          )}
        </div>
        <div className="row small muted">
          {mode === "live" ? <Elapsed start={w.started_at_local} /> : <EditTime w={w} onSaved={reload} />}
          <button className="link-btn" onClick={() => setReordering({})}>
            Reorder
          </button>
          {mode === "live" && (
            <button className="link-btn danger" onClick={discard}>
              Cancel workout
            </button>
          )}
        </div>
        <textarea
          className="notes-input"
          rows={1}
          placeholder="Workout notes"
          defaultValue={w.notes ?? ""}
          onBlur={(e) => (e.target.value || null) !== w.notes && run(() => api.updateWorkout(w.id, { notes: e.target.value || null }))}
        />
        {error && <p className="error">{error}</p>}
      </header>

      <div className="workout-groups" ref={holdRef}>
        {blocks(w.exercises).map((g, gi) => {
          const canPair = g.superset !== null && g.items.every((e) => e.kind !== "distance_duration");
          const pair = canPair && paired;
          const missed = g.superset !== null ? missedSets(g.items) : undefined;
          return (
            <section
              key={gi}
              className={g.superset !== null ? "card superset-card superset-row" : "card"}
              data-group={g.superset ?? undefined}
              data-hold={g.items[0].id}
            >
              {g.superset !== null && (
                <div className="superset-label small">
                  <span>
                    Superset
                    {!pair &&
                      ` · rounds of ${g.items.map((_, i) => `${String.fromCharCode(65 + (g.superset! % 26))}${i + 1}`).join(" → ")}`}
                  </span>
                  {canPair && (
                    <button className="link-btn" onClick={() => setPaired(!paired)}>
                      {paired ? "Separate sets" : "Pair sets"}
                    </button>
                  )}
                </div>
              )}
              {g.items.map((e, i) => (
                <ExerciseBlock
                  key={e.id}
                  e={e}
                  prev={prev.get(e.id)}
                  muscles={muscles}
                  live={mode === "live"}
                  onChanged={reload}
                  onError={setError}
                  grouped={g.superset !== null}
                  letter={pair ? letterOf(i) : undefined}
                  missed={missed}
                  onCompleted={(rest, setId, done) => onTicked(g.items, [setId], done, rest)}
                  onSwap={() => setPicker({ kind: "swap", we: e })}
                  onSuperset={free(e).length > 0 ? () => setSupersetting(e) : undefined}
                  onUnsuperset={
                    e.superset !== null
                      ? () => run(() => api.reorderExercises(w.id, toOrder(removeFromSuperset(w.exercises, e.id))))
                      : undefined
                  }
                />
              ))}
              {pair && (
                <PairedSets
                  items={g.items}
                  prev={prev}
                  missed={missed!}
                  onChanged={reload}
                  onError={setError}
                  onCompleted={(setIds, done) => onTicked(g.items, setIds, done, 0)}
                />
              )}
              {g.superset !== null && (
                <div className="exercise-actions superset-actions">
                  <button className="link-btn" onClick={() => run(() => Promise.all(g.items.map((x) => api.addSet(x.id))))}>
                    + Round
                  </button>
                  <label className="small muted">
                    Rest after round{" "}
                    <RestSelect
                      value={Math.max(...g.items.map((x) => x.rest_s ?? 0))}
                      onChange={(r) => run(() => Promise.all(g.items.map((x) => api.updateWorkoutExercise(x.id, { rest_s: r }))))}
                    />
                  </label>
                </div>
              )}
            </section>
          );
        })}
      </div>

      <button className="button wide-btn" onClick={() => setPicker({ kind: "add" })}>
        + Add exercise
      </button>

      {mode === "live" && <RestTimer timer={timer} />}

      {picker && (
        <ExercisePicker
          title={picker.kind === "add" ? "Add exercise" : `Swap ${picker.we.name}`}
          similarTo={picker.kind === "swap" ? picker.we.exercise_id : null}
          onClose={() => setPicker(null)}
          onPick={(ex) => {
            const p = picker;
            setPicker(null);
            run(() => (p.kind === "add" ? api.addExercise(w.id, ex.id) : api.swapExercise(p.we.id, ex.id)));
          }}
        />
      )}
      {supersetting && (
        <SupersetPicker
          e={supersetting}
          free={free(supersetting)}
          onClose={() => setSupersetting(null)}
          onPick={(ids) => {
            setSupersetting(null);
            run(() => makeSuperset(w.id, w.exercises, supersetting.id, ids));
          }}
        />
      )}
      {reordering && (
        <ReorderDialog
          items={w.exercises}
          grab={reordering.grab}
          onDone={(items) => {
            setReordering(null);
            if (items) run(() => api.reorderExercises(w.id, toOrder(items)));
          }}
        />
      )}
    </div>
  );
}

const toOrder = (items: { id: number; superset: number | null }[]) =>
  items.map((x) => ({ workout_exercise_id: x.id, superset: x.superset }));

/** a, b, c…: which exercise of a paired superset a row belongs to. */
const letterOf = (i: number) => String.fromCharCode(97 + i);

/** What comes after ticking `justDone` sets: in a superset the partner, otherwise the next unticked
 *  set in order. Counts the sets being ticked as done (state hasn't reloaded yet). */
function nextSetLabel(w: WorkoutDetail, justDone: number[]): string {
  const ex = w.exercises;
  const i = ex.findIndex((e) => e.sets.some((s) => s.id === justDone[justDone.length - 1]));
  const open = (e: ExerciseView) => e.sets.filter((s) => !s.completed && !justDone.includes(s.id)).length;
  const label = (e: ExerciseView) => `Next: ${e.name} · set ${e.sets.length - open(e) + 1}`;
  const cur = ex[i];
  if (cur && cur.superset !== null) {
    const group = ex.filter((e) => e.superset === cur.superset);
    const after = [...group.slice(group.indexOf(cur) + 1), ...group.slice(0, group.indexOf(cur) + 1)];
    const partner = after.find((e) => open(e) > 0);
    if (partner) return label(partner);
  }
  const next = [...ex.slice(i), ...ex.slice(0, i)].find((e) => open(e) > 0);
  return next ? label(next) : "Last set done. Finish when you're ready";
}

/** Supersets `picked` with an exercise, then evens out their sets (a superset is done in rounds). */
async function makeSuperset(workoutId: number, exercises: ExerciseView[], id: number, picked: number[]) {
  const next = addToSuperset(exercises, id, picked);
  await api.reorderExercises(workoutId, toOrder(next));
  const g = next.find((x) => x.id === id)!.superset;
  const members = next.filter((x) => x.superset === g);
  const most = Math.max(...members.map((x) => workingRounds(x.sets)));
  for (const x of members) for (let n = workingRounds(x.sets); n < most; n++) await api.addSet(x.id);
}

/** Plate step for suggestions: 5 lb / 2.5 kg, half that for light weights. */
function suggestedWeight(p: NonNullable<Previous["progression"]>, unit: "kg" | "lb"): number {
  const w = toUnit(p.weight_kg, unit);
  const step = unit === "lb" ? (w >= 50 ? 5 : 2.5) : w >= 20 ? 2.5 : 1.25;
  const target = p.kind === "increase" ? w + step : p.kind === "decrease" ? w - step : w * p.scale;
  const rounded = Math.max(step, Math.round(target / step) * step);
  return unit === "lb" ? rounded * KG_PER_LB : rounded;
}

const REST_CHOICES = [0, 15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300];

function RestSelect({ value, onChange }: { value: number; onChange: (s: number) => void }) {
  return (
    <select className="select inline" value={value} onChange={(x) => onChange(Number(x.target.value))}>
      {REST_CHOICES.concat(value && !REST_CHOICES.includes(value) ? [value] : []).map((r) => (
        <option key={r} value={r}>
          {r === 0 ? "off" : formatClock(r)}
        </option>
      ))}
    </select>
  );
}

function Elapsed({ start }: { start: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="elapsed">⏱ {formatClock(Math.max(0, (now - parseLocal(start).getTime()) / 1000))}</span>;
}

function EditTime({ w, onSaved }: { w: WorkoutDetail; onSaved: () => void }) {
  return (
    <>
      <input
        type="datetime-local"
        defaultValue={w.started_at_local.slice(0, 16).replace(" ", "T")}
        onBlur={(e) =>
          e.target.value && api.updateWorkout(w.id, { started_at_local: e.target.value.replace("T", " ") + ":00" }).then(onSaved)
        }
      />
      <label>
        <input
          type="number"
          inputMode="numeric"
          className="mini-input"
          defaultValue={w.duration_s ? Math.round(w.duration_s / 60) : ""}
          onBlur={(e) => api.updateWorkout(w.id, { duration_s: e.target.value ? Number(e.target.value) * 60 : null }).then(onSaved)}
        />{" "}
        min
      </label>
    </>
  );
}

// ---- One exercise ---------------------------------------------------------------------------------

function ExerciseBlock({
  e,
  prev,
  muscles,
  live,
  onChanged,
  onError,
  onCompleted,
  onSwap,
  onSuperset,
  onUnsuperset,
  grouped,
  letter,
  missed,
}: {
  e: ExerciseView;
  prev?: Previous;
  muscles: Muscle[];
  live: boolean;
  onChanged: () => void;
  onError: (m: string) => void;
  onCompleted: (restS: number, setId: number, done: boolean) => void;
  onSwap: () => void;
  onSuperset?: () => void;
  onUnsuperset?: () => void;
  /** In a superset: rounds and rest are set once for the group. */
  grouped?: boolean;
  /** In a paired superset: this exercise's letter. Its sets are in the shared table instead. */
  letter?: string;
  /** Unticked sets whose superset round is partly done. */
  missed?: Set<number>;
}) {
  const { unit } = usePrefs();
  const [more, setMore] = useState(false);
  const [editingSticky, setEditingSticky] = useState(false);
  const name = (id: string) => muscles.find((m) => m.id === id)?.name ?? id;
  const run = (f: () => Promise<unknown>) =>
    f()
      .then(onChanged)
      .catch((x) => onError(String(x)));
  const update = (u: Parameters<typeof api.updateWorkoutExercise>[1]) => run(() => api.updateWorkoutExercise(e.id, u));
  const perHand = e.load_mode === "per_hand";
  const kind = e.kind ?? "weight_reps";
  // Cardio: which of the machine's numbers to log (floors or steps, meters or watts). What's
  // already logged decides, then your last choice for this exercise.
  const metrics = cardioMetrics(e.name, unit);
  const [picked, setPicked] = useState<string | null>(null);
  const [usual, setUsual] = useStored<string | null>(`cardio-metric:${e.exercise_id}`, null);
  const logged = (sets?: CardioValues[]) => metrics.find((m) => sets?.some((s) => s[m.field] != null))?.label;
  const wanted = picked ?? logged(e.sets) ?? usual ?? logged(prev?.sets);
  const metric = metrics.find((m) => m.label === wanted) ?? metrics[0];
  const watch = useStopwatch(`cardio-stopwatch:${e.id}`);
  // The segment being timed, or the next unfinished one if that's gone or already ticked.
  const open = e.sets.filter((s) => !s.completed);
  const timedSet = (open.find((s) => s.id === watch.target) ?? open[0])?.id;
  const reps = e.rep_min && e.rep_max && e.rep_min !== e.rep_max ? `${e.rep_min}–${e.rep_max}` : (e.rep_max ?? e.rep_min);
  const target =
    e.target_sets && reps ? `${e.target_sets} × ${reps}` : e.target_sets ? `${e.target_sets} sets` : reps ? `${reps} reps` : null;

  return (
    <div className="exercise-live">
      <header className="exercise-live-head">
        <div className="exercise-title">
          <h3 className={letter && "lettered"}>
            {letter && <span className="muted">{letter}</span>}
            {e.name}
          </h3>
          <div className="chips">
            {target && <span className="chip strong">{target}</span>}
            {e.equipment && <span className="chip">{EQUIPMENT_LABELS[e.equipment] ?? e.equipment}</span>}
            {perHand && <span className="chip">per hand</span>}
            {prev?.primary.map((m) => (
              <span key={m} className="chip">
                {name(m)}
              </span>
            ))}
          </div>
        </div>
        <select
          className="menu-select"
          value=""
          aria-label="Exercise options"
          onChange={(x) => {
            const v = x.target.value;
            x.target.value = "";
            if (v === "swap") onSwap();
            if (v === "superset") onSuperset?.();
            if (v === "unsuperset") onUnsuperset?.();
            if (v === "warmup") run(() => api.addWarmupSet(e.id));
            if (v === "note") setMore(true);
            if (v === "sticky") setEditingSticky(true);
            if (v === "remove")
              ask(`Remove ${e.name}?`).then((ok) => {
                if (ok) run(() => api.removeExercise(e.id));
              });
            if (v === "info" && e.exercise_id) navigate(`/exercises/${e.exercise_id}`);
            if (v === "perhand") run(() => api.updateWorkoutExercise(e.id, { load_mode: perHand ? "total" : "per_hand" }));
          }}
        >
          <option value="">⋯</option>
          <option value="swap">Replace exercise</option>
          {onSuperset && <option value="superset">{grouped ? "Add to superset" : "Create superset"}</option>}
          {onUnsuperset && <option value="unsuperset">Remove from superset</option>}
          <option value="warmup">Add warm-up set</option>
          <option value="note">Add note (this workout)</option>
          {e.exercise_id && <option value="sticky">Sticky note (every time)</option>}
          <option value="perhand">{perHand ? "Weights are total" : "Weights are per hand"}</option>
          <option value="info">History & charts</option>
          <option value="remove">Remove exercise</option>
        </select>
      </header>

      {editingSticky && e.exercise_id ? (
        <StickyEditor
          initial={prev?.setup_note ?? ""}
          onDone={(note) => {
            setEditingSticky(false);
            if (note !== null) run(() => api.setStickyNote(e.exercise_id!, note));
          }}
        />
      ) : (
        prev?.setup_note && (
          <button
            className="sticky-note small"
            onClick={() => setEditingSticky(true)}
            title="Sticky note: shown every time you do this exercise"
          >
            📌 {prev.setup_note}
          </button>
        )
      )}
      {prev?.notes && (
        <div className="last-time small">
          <div className="muted">“{prev.notes}”</div>
        </div>
      )}

      {live && kind === "distance_duration" && (
        <Stopwatch
          watch={watch}
          onStart={() => run(async () => watch.start(timedSet ?? (await api.addSet(e.id))))}
          onStop={() => {
            const t = watch.stop();
            if (t) run(async () => api.updateSet(timedSet ?? (await api.addSet(e.id)), t));
          }}
        />
      )}
      {!letter && (
        <table className="set-table">
          <thead>
            <tr className="muted small">
              <th>Set</th>
              <th>Previous</th>
              {kind === "distance_duration" ? (
                <>
                  <th>
                    <MetricLabel
                      metrics={metrics}
                      metric={metric}
                      onPick={(m) => {
                        setPicked(m.label);
                        setUsual(m.label);
                      }}
                    />
                  </th>
                  <th>Time</th>
                </>
              ) : kind === "duration" ? (
                <th>Seconds</th>
              ) : (
                <>
                  <th>
                    {weightSign(kind)}
                    {unit}
                    {perHand ? "/hand" : ""}
                  </th>
                  <th>Reps</th>
                </>
              )}
              <th aria-label="Done" />
            </tr>
          </thead>
          <tbody>
            {setRows(e, prev, unit).map((x) => (
              <SetRow
                key={x.s.id}
                {...x}
                name={e.name}
                kind={kind}
                metric={metric}
                stopTimer={
                  x.s.id === timedSet && (watch.running || watch.stopped)
                    ? () => {
                        const t = watch.stop();
                        watch.clear();
                        return t;
                      }
                    : undefined
                }
                missed={missed?.has(x.s.id)}
                onChanged={onChanged}
                onError={onError}
                onCompleted={(done) => onCompleted(kind === "distance_duration" ? 0 : (e.rest_s ?? 0), x.s.id, done)}
              />
            ))}
          </tbody>
        </table>
      )}

      <div className="exercise-actions">
        {!grouped && (
          <>
            <button className="link-btn" onClick={() => run(() => api.addSet(e.id))}>
              {kind === "distance_duration" ? "+ Segment" : "+ Set"}
            </button>
            {kind !== "distance_duration" && (
              <label className="small muted">
                Rest <RestSelect value={e.rest_s ?? 0} onChange={(r) => update({ rest_s: r })} />
              </label>
            )}
          </>
        )}
        <div className="intent" role="group" aria-label="Next time">
          <span className="small muted">Next time</span>
          {(["down", "hold", "up"] as const).map((v) => (
            <button
              key={v}
              className={`intent-btn${e.next_intent === v ? " active" : ""}${prev?.next_intent === v ? " last" : ""}`}
              title={{ up: "Go up", hold: "Hold", down: "Go down" }[v] + (prev?.next_intent === v ? " (your rating last time)" : "")}
              onClick={() => update({ next_intent: e.next_intent === v ? null : v })}
            >
              {{ up: "↑", hold: "=", down: "↓" }[v]}
            </button>
          ))}
        </div>
        <button className="link-btn" onClick={() => setMore(!more)}>
          {more ? "Less" : e.notes ? "Note ✎" : "Note & joints"}
        </button>
      </div>

      {more && (
        <div className="exercise-more">
          <textarea
            rows={2}
            placeholder="Notes for this exercise today"
            defaultValue={e.notes ?? ""}
            onBlur={(x) => (x.target.value || null) !== e.notes && update({ notes: x.target.value || null })}
          />
          {(["elbow", "knee", "shoulder"] as const).map((j) => (
            <div key={j} className="rating-row small">
              <span>{j[0].toUpperCase() + j.slice(1)} discomfort</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} className={e[j] === n ? "rating active" : "rating"} onClick={() => update({ [j]: e[j] === n ? null : n })}>
                  {n}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const weightSign = (kind: string) => (kind === "bodyweight_reps" ? "+" : kind === "assisted_bodyweight" ? "−" : "");

/** Each set of an exercise with its label, last time's values and the suggested weight. */
function setRows(e: ExerciseView, prev: Previous | undefined, unit: "kg" | "lb") {
  // Last time's values for each set, warm-up to warm-up and working set to working set; working
  // sets show the suggested weight when there is one (add weight, step down, deload or come back
  // from a layoff).
  const warm = (x: { set_type: string }) => x.set_type === "warmup";
  const suggested = prev?.progression ? suggestedWeight(prev.progression, unit) : null;
  const lastTime = (s: SetView) => {
    const same = e.sets.filter((x) => warm(x) === warm(s));
    return prev?.sets.filter((x) => warm(x) === warm(s))[same.indexOf(s)];
  };
  // Only sets done at last time's top weight move; lighter ramp-up sets (and warm-ups) keep theirs.
  // After a layoff every working set gets lighter by the same share.
  const suggestFor = (s: SetView) => {
    if (suggested == null || warm(s)) return null;
    const w = lastTime(s)?.weight_kg;
    if (prev!.progression!.kind === "comeback") return w ? suggestedWeight({ ...prev!.progression!, weight_kg: w }, unit) : null;
    return w == null || Math.abs(w - prev!.progression!.weight_kg) < 0.01 ? suggested : null;
  };
  let normal = 0;
  return e.sets.map((s) => {
    if (s.set_type === "normal" || s.set_type === "failure") normal++;
    return { s, label: setLabel(s.set_type, normal), p: lastTime(s), suggestKg: suggestFor(s) };
  });
}

/** What ticking a set would save, or null when there's nothing entered or to copy. */
type Collect = () => Parameters<typeof api.updateSet>[1] | null;

/** The sets of a superset as rounds: a row per exercise and one ✓ for the round. */
function PairedSets({
  items,
  prev,
  missed,
  onChanged,
  onError,
  onCompleted,
}: {
  items: ExerciseView[];
  prev: Map<number, Previous>;
  missed: Set<number>;
  onChanged: () => void;
  onError: (m: string) => void;
  onCompleted: (setIds: number[], done: boolean) => void;
}) {
  const { unit } = usePrefs();
  const collect = useRef(new Map<number, Collect>());
  const rows = new Map(items.flatMap((e) => setRows(e, prev.get(e.id), unit)).map((x) => [x.s.id, x]));
  const perHand = items.every((e) => e.load_mode === "per_hand");
  const weights = new Set(items.filter((e) => e.kind !== "duration").map((e) => weightSign(e.kind ?? "weight_reps") + unit));

  async function toggle(round: { ex: number; s: SetView }[]) {
    const open = round.filter((x) => !x.s.completed);
    const change = open.length ? open : round;
    const updates = change.map((x) => (open.length ? collect.current.get(x.s.id)!() : {}));
    const empty = updates.indexOf(null);
    if (empty >= 0) return onError(`Enter the ${items[change[empty].ex].name} set first (nothing to copy from last time).`);
    try {
      for (const [i, x] of change.entries()) await api.updateSet(x.s.id, { ...updates[i], completed: open.length > 0 });
    } catch (x) {
      onChanged();
      return onError(String(x));
    }
    onChanged();
    onCompleted(
      change.map((x) => x.s.id),
      open.length > 0,
    );
  }

  return (
    <table className="set-table paired">
      <thead>
        <tr className="muted small">
          <th>Set</th>
          <th>Previous</th>
          <th>
            {[...weights].join(" · ")}
            {perHand ? "/hand" : ""}
          </th>
          <th>Reps</th>
          <th aria-label="Done" />
        </tr>
      </thead>
      {rounds(items).map((round) => {
        const done = round.every((x) => x.s.completed);
        const late = round.some((x) => missed.has(x.s.id));
        return (
          <tbody key={round[0].s.id}>
            {round.map(({ ex, s }, i) => (
              <SetRow
                key={s.id}
                {...rows.get(s.id)!}
                kind={items[ex].kind ?? "weight_reps"}
                onChanged={onChanged}
                onError={onError}
                onCompleted={(d) => onCompleted([s.id], d)}
                pair={{
                  letter: letterOf(ex),
                  single: round.length === 1,
                  collect,
                  check: i === 0 && (
                    <td rowSpan={round.length} className="round-check">
                      <button
                        className={done ? "check done" : late ? "check missed" : "check"}
                        onClick={() => toggle(round)}
                        aria-label={done ? "Mark round not done" : "Round done"}
                      >
                        ✓
                      </button>
                    </td>
                  ),
                }}
              />
            ))}
          </tbody>
        );
      })}
    </table>
  );
}

function SetRow({
  s,
  label,
  p,
  kind,
  onChanged,
  onError,
  onCompleted,
  suggestKg,
  name = "",
  metric,
  stopTimer,
  missed,
  pair,
}: {
  s: SetView;
  label: string;
  p?: PrevSet;
  /** Suggested weight for this set (shown in the empty weight box instead of last time's). */
  suggestKg?: number | null;
  /** Exercise name (cardio: picks pace, speed or /500 m). */
  name?: string;
  /** Cardio: which of the machine's numbers the first box is. */
  metric?: CardioMetric;
  /** On the segment being timed: ticking it stops the timer and records its time. */
  stopTimer?: () => Timed | null;
  kind: string;
  /** Its superset partner's set in this round is ticked and this one isn't. */
  missed?: boolean;
  /** In a paired superset: the round's ✓ cell (on its first row), which reads this row through `collect`. */
  pair?: { letter: string; single: boolean; check: ReactNode; collect: RefObject<Map<number, Collect>> };
  onChanged: () => void;
  onError: (m: string) => void;
  onCompleted: (done: boolean) => void;
}) {
  const { unit } = usePrefs();
  const fmtNum = (v: number | null, d = 2) => (v == null ? "" : String(Math.round(v * 10 ** d) / 10 ** d));
  const amount = (v?: CardioValues) => (metric && v?.[metric.field] != null ? fmtNum(v[metric.field]! / metric.factor, metric.digits) : "");
  const [a, setA] = useState(""); // weight / distance (or floors, watts, …) / seconds
  const [b, setB] = useState(""); // reps / time
  const first = useRef(true);
  useEffect(() => {
    if (kind === "distance_duration") {
      setA(amount(s));
      setB(s.duration_s != null ? formatClock(s.duration_s) : "");
    } else if (kind === "duration") {
      setA(fmtNum(s.duration_s, 0));
    } else {
      setA(s.weight_kg == null ? "" : formatWeight(s.weight_kg, unit));
      setB(s.reps == null ? "" : String(s.reps));
    }
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, s.weight_kg, s.reps, metric && s[metric.field], s.duration_s, unit, kind, metric?.label]);

  const placeholderA =
    kind === "distance_duration"
      ? amount(p)
      : kind === "duration"
        ? fmtNum(p?.duration_s ?? null, 0)
        : (suggestKg ?? p?.weight_kg) != null
          ? formatWeight((suggestKg ?? p?.weight_kg)!, unit)
          : "";
  const placeholderB =
    kind === "distance_duration" ? (p?.duration_s != null ? formatClock(p.duration_s) : "") : p?.reps != null ? String(p.reps) : "";
  const prevText = !p
    ? "—"
    : kind === "distance_duration"
      ? [placeholderA, placeholderB].filter(Boolean).join(" · ") || "—"
      : kind === "duration"
        ? `${fmtNum(p.duration_s, 0)}s`
        : p.weight_kg
          ? `${formatWeight(p.weight_kg, unit)} × ${p.reps ?? "?"}`
          : `${p.reps ?? "?"} reps`;

  function values(useFallback: boolean) {
    const va = a.trim() || (useFallback ? placeholderA : "");
    const vb = b.trim() || (useFallback ? placeholderB : "");
    if (kind === "distance_duration") {
      const n = va ? Number(va) * metric!.factor : null;
      return { [metric!.field]: metric!.field === "steps" && n != null ? Math.round(n) : n, duration_s: parseTime(vb) };
    }
    if (kind === "duration") return { duration_s: va ? Number(va) : null };
    const w = va === "" ? (kind === "weight_reps" ? null : 0) : Number(va);
    return { weight_kg: w == null ? null : unit === "lb" ? w * KG_PER_LB : w, reps: vb === "" ? null : Math.round(Number(vb)) };
  }

  const save = (extra: object = {}) =>
    api
      .updateSet(s.id, { ...values(false), ...extra })
      .then(onChanged)
      .catch((x) => onError(String(x)));

  const collect: Collect = () => {
    const v = values(true);
    const missing =
      kind === "distance_duration"
        ? (v as CardioValues)[metric!.field] == null && v.duration_s == null
        : kind === "duration"
          ? v.duration_s == null
          : (v as { reps: number | null }).reps == null;
    return missing ? null : v;
  };
  useEffect(() => {
    pair?.collect.current.set(s.id, collect);
  });

  async function toggle() {
    if (s.completed) {
      await save({ completed: false });
      onCompleted(false);
      return;
    }
    const timed = stopTimer?.();
    const v = timed ? { ...values(true), ...timed } : collect();
    if (!v) return onError("Enter the set first (nothing to copy from last time).");
    await api.updateSet(s.id, { ...v, completed: true }).catch((x) => onError(String(x)));
    onChanged();
    onCompleted(true);
  }

  return (
    <>
      <tr className={s.completed ? `done set-${s.set_type}` : `set-${s.set_type}`}>
        <td>
          <select
            className="set-type"
            value={s.set_type}
            aria-label="Set type"
            onChange={(x) => {
              if (x.target.value === "delete") api.removeSet(s.id).then(onChanged);
              else if (x.target.value === "only") toggle();
              else api.updateSet(s.id, { set_type: x.target.value }).then(onChanged);
            }}
          >
            <option value="normal">
              {label}
              {pair?.letter}
            </option>
            <option value="warmup">W{pair?.letter} · warm-up</option>
            <option value="drop">D{pair?.letter} · drop</option>
            <option value="failure">F{pair?.letter} · failure</option>
            {pair && !pair.single && <option value="only">{s.completed ? "Un-tick only this set" : "Tick only this set"}</option>}
            <option value="delete">Delete set</option>
          </select>
        </td>
        <td className="muted small prev-cell">{prevText}</td>
        <td colSpan={pair && kind === "duration" ? 2 : undefined}>
          <input
            inputMode="decimal"
            className="num"
            value={a}
            placeholder={placeholderA}
            onChange={(x) => setA(x.target.value)}
            onBlur={() => !first.current && save()}
          />
          {pair && kind === "duration" && <span className="muted small"> sec</span>}
        </td>
        {kind !== "duration" && (
          <td>
            <input
              inputMode={kind === "distance_duration" ? "text" : "numeric"}
              className="num"
              value={b}
              placeholder={placeholderB}
              onChange={(x) => setB(x.target.value)}
              onBlur={() => save()}
            />
          </td>
        )}
        {pair ? (
          pair.check
        ) : (
          <td>
            <button
              className={s.completed ? "check done" : missed ? "check missed" : "check"}
              onClick={toggle}
              aria-label={s.completed ? "Mark not done" : "Done"}
            >
              ✓
            </button>
          </td>
        )}
      </tr>
      {kind === "distance_duration" && <CardioExtra s={s} values={values(true)} name={name} unit={unit} onChanged={onChanged} />}
    </>
  );
}

/** Under a cardio segment: its pace (or speed) as you type, and optional heart rate and calories. */
function CardioExtra({
  s,
  values,
  name,
  unit,
  onChanged,
}: {
  s: SetView;
  values: CardioValues;
  name: string;
  unit: "kg" | "lb";
  onChanged: () => void;
}) {
  const [hr, setHr] = useState(s.avg_hr != null ? String(s.avg_hr) : "");
  const [kcal, setKcal] = useState(s.kcal != null ? String(Math.round(s.kcal)) : "");
  const pace = cardioRateText(values, name, unit);
  const num = (t: string) => (t.trim() === "" ? null : Number(t));
  return (
    <tr className="cardio-extra">
      <td />
      <td colSpan={4}>
        <div className="row small muted cardio-extra-row">
          <span className="cardio-pace">{pace}</span>
          <label>
            ♥
            <input
              className="input mini-input"
              inputMode="numeric"
              placeholder="bpm"
              aria-label="Average heart rate"
              value={hr}
              onChange={(x) => setHr(x.target.value)}
              onBlur={() => num(hr) !== s.avg_hr && api.updateSet(s.id, { avg_hr: num(hr) }).then(onChanged)}
            />
          </label>
          <label>
            🔥
            <input
              className="input mini-input"
              inputMode="numeric"
              placeholder="kcal"
              value={kcal}
              onChange={(x) => setKcal(x.target.value)}
              onBlur={() => num(kcal) !== s.kcal && api.updateSet(s.id, { kcal: num(kcal) }).then(onChanged)}
            />
          </label>
        </div>
      </td>
    </tr>
  );
}

// ---- Superset picker -------------------------------------------------------------------------------

function SupersetPicker({
  e,
  free,
  onClose,
  onPick,
}: {
  e: ExerciseView;
  free: ExerciseView[];
  onClose: () => void;
  onPick: (ids: number[]) => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <Modal title={e.superset === null ? "Create superset" : "Add to superset"} onClose={onClose}>
      <p className="muted small">Superset {e.name} with:</p>
      <div className="superset-pick">
        {free.map((x) => (
          <label key={x.id} className="check">
            <input
              type="checkbox"
              checked={picked.includes(x.id)}
              onChange={() => setPicked(picked.includes(x.id) ? picked.filter((id) => id !== x.id) : [...picked, x.id])}
            />
            {x.name}
          </label>
        ))}
      </div>
      <button className="button primary wide-btn" disabled={!picked.length} onClick={() => onPick(picked)}>
        {e.superset === null ? "Create superset" : "Add to superset"}
      </button>
    </Modal>
  );
}

function StickyEditor({ initial, onDone }: { initial: string; onDone: (note: string | null) => void }) {
  const [v, setV] = useState(initial);
  return (
    <div className="sticky-editor">
      <div className="small muted">Sticky note: shown every time you log this exercise (seat height, cues, reminders).</div>
      <textarea rows={2} value={v} autoFocus onChange={(x) => setV(x.target.value)} />
      <div className="row" style={{ marginTop: 4 }}>
        <button className="button small primary" onClick={() => onDone(v)}>
          Save
        </button>
        <button className="button small" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
