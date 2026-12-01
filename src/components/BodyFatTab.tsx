import { useEffect, useMemo, useState } from "react";
import { api, type InBodyScan, type MeasurementRow, type WeighInRow } from "../api";
import { usePrefs } from "../App";
import { TimeSeriesChart, type Series } from "../charts/TimeSeriesChart";
import { inRange, type Range } from "../charts/RangePicker";
import { bodyFatSeries, recentAverage, weightSplit, type Pt, type Sex } from "../bodyfat";
import { parseLocal, toUnit } from "../format";
import { COMPARE_CHANGED, CompareCard, parseAges, Standing, whoOf } from "./Standing";

const CM_PER_IN = 2.54;
const axis = (v: number) => String(Number(v.toFixed(1)));

/** Your profile (sex, height, birth year: "data"), or body fat % (scans, Navy and RFM estimates)
 *  and lean, muscle and fat mass, measured and estimated ("charts"). */
export function BodyFatTab({ mode, range }: { mode: "data" | "charts"; range?: Range }) {
  const { unit } = usePrefs();
  const [data, setData] = useState<{ m: MeasurementRow[]; scans: InBodyScan[]; w: WeighInRow[] } | null>(null);
  const [sex, setSex] = useState<Sex | null>(null);
  const [heightCm, setHeightCm] = useState<number | null>(null);
  const [heightText, setHeightText] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [ages, setAges] = useState<number[]>([]);
  const inches = unit === "lb";

  useEffect(() => {
    Promise.all([api.measurements(), api.analysisScans(), api.weighIns(true)]).then(([m, scans, w]) => setData({ m, scans, w }));
    api.getSetting("sex").then((s) => setSex(s === "male" || s === "female" ? s : null));
    api.getSetting("birth_year").then((y) => setBirthYear(y ?? ""));
    const loadAges = () => api.getSetting("compare_ages").then((a) => setAges(parseAges(a)));
    loadAges();
    window.addEventListener(COMPARE_CHANGED, loadAges);
    api.getSetting("height_cm").then((h) => {
      const v = h ? Number(h) : null;
      setHeightCm(v);
      if (v) setHeightText(String(Math.round((inches ? v / CM_PER_IN : v) * 10) / 10));
    });
    return () => window.removeEventListener(COMPARE_CHANGED, loadAges);
  }, []);

  const s = useMemo(() => data && bodyFatSeries(data.m, data.scans, data.w, sex, heightCm), [data, sex, heightCm]);
  if (!s) return null;

  const saveHeight = (text: string) => {
    setHeightText(text);
    const v = Number(text);
    if (!v) return;
    const cm = inches ? v * CM_PER_IN : v;
    setHeightCm(cm);
    api.setSetting("height_cm", String(cm));
  };
  const saveSex = (v: Sex) => {
    setSex(v);
    api.setSetting("sex", v);
  };
  const saveBirthYear = (text: string) => {
    setBirthYear(text);
    if (/^(19|20)\d\d$/.test(text)) api.setSetting("birth_year", text);
  };

  const fat: Series[] = [
    { id: "inbody", label: "Scans", points: s.measured },
    { id: "navy", label: "Navy (tape)", points: s.navy },
    { id: "rfm", label: "RFM (waist)", points: s.rfm },
    { id: "logged", label: "Logged", points: s.logged, style: "points" },
  ].filter((x) => x.points.length) as Series[];
  const kg = (pts: Pt[]) => pts.map((p) => ({ t: p.t, v: toUnit(p.v, unit) }));
  const nonEmpty = (xs: Series[]) => xs.filter((x) => x.points.length);
  const lean = nonEmpty([
    { id: "ffm", label: "Lean (scans)", points: kg(s.leanMeasured) },
    { id: "lean", label: "Lean (estimate)", points: kg(s.leanEstimated) },
    { id: "smm", label: "Muscle (scans)", points: kg(s.smm) },
    { id: "smm-est", label: "Muscle (estimate)", points: kg(s.smmEstimated) },
  ]);
  const fatMass = nonEmpty([
    { id: "bfm", label: "Fat mass (scans)", points: kg(s.fatMeasured) },
    { id: "bfm-est", label: "Fat mass (estimate)", points: kg(s.fatEstimated) },
  ]);
  const needsProfile = !sex || !heightCm;
  const who = whoOf(sex, /^(19|20)\d\d$/.test(birthYear) ? birthYear : null, null, ages);
  const compare = who && heightCm ? comparisons(data!.scans, s, heightCm) : [];

  if (mode === "data")
    return (
      <section className="card">
        <h2 className="section-title">Profile</h2>
        <div className="row">
          <span className="small muted">Your profile:</span>
          <div className="segmented">
            {(["male", "female"] as Sex[]).map((v) => (
              <button key={v} className={sex === v ? "active" : ""} onClick={() => saveSex(v)}>
                {v === "male" ? "Male" : "Female"}
              </button>
            ))}
          </div>
          <label className="row small">
            Height
            <input className="input small-input" inputMode="decimal" value={heightText} onChange={(e) => saveHeight(e.target.value)} />
            {inches ? "in" : "cm"}
          </label>
          <label className="row small">
            Born
            <input
              className="input small-input"
              inputMode="numeric"
              placeholder="year"
              value={birthYear}
              onChange={(e) => saveBirthYear(e.target.value.trim())}
            />
          </label>
        </div>
        <p className="muted small">
          Navy uses waist and neck{sex === "female" ? " and hips" : ""} measured within two weeks of each other; RFM uses waist
          only. Both are estimates, typically within ±3–4 % of a scan. Comparisons with other adults need your birth year, or pick age groups
          to compare with under Charts.
        </p>
      </section>
    );

  return (
    <>
      <section className="card">
        <h2 className="section-title">Body fat %</h2>
        {fat.length ? (
          <TimeSeriesChart series={fat} unit="%" height={240} yFormat={axis} title="Body fat %" range={range} />
        ) : (
          <p className="muted small">
            {needsProfile
              ? "Set sex and height under Data & metrics › Body, then log waist and neck there (or add a body-composition scan)."
              : "Log waist and neck under Data & metrics › Body, or add a body-composition scan."}
          </p>
        )}
      </section>
      {compare.length > 0 && who && (
        <CompareCard>
          {compare.map((c) => (
            <Standing key={c.metric} {...c} who={who} />
          ))}
          <p className="muted small">
            Against US adults of your sex and {ages.length ? "chosen age groups" : "age"}, measured by DXA scan. Scale and tape estimates read differently from DXA (often a few
            points lower body fat), so treat these as a rough guide. Your dot is a recent average of your current scale's readings: each counts
            half as much for every week older.
          </p>
        </CompareCard>
      )}
      {!who && (s.measured.length > 0 || s.navy.length > 0) && (
        <p className="muted small">Set sex, height and birth year under Data & metrics › Body to see how you compare with other adults.</p>
      )}
      <section className="card">
        <h2 className="section-title">Lean and muscle mass</h2>
        {lean.length ? (
          <TimeSeriesChart series={lean} unit={unit} height={240} yFormat={axis} title="Lean and muscle mass" range={range} />
        ) : (
          <p className="muted small">Needs body fat readings (above) and weigh-ins within a week of them.</p>
        )}
      </section>
      {fatMass.length > 0 && (
        <section className="card">
          <h2 className="section-title">Fat mass</h2>
          <TimeSeriesChart series={fatMass} unit={unit} height={220} yFormat={axis} title="Fat mass" range={range} />
        </section>
      )}
      <WhereTheWeightWent scans={data!.scans} range={range} unit={unit} />
      <p className="muted small">
        Estimates use your weight at each tape measurement: lean = weight × (1 − body fat %), fat = weight × body fat %, and
        muscle = lean × {Math.round(s.muscleShare * 100)} %
        {s.muscleShareFromScans ? " (your skeletal muscle share of lean mass on your scans)" : " (a typical share; a scan calibrates it)"}.
        Lean mass includes water and glycogen, so expect noise.
      </p>
    </>
  );
}

/** Bone mineral as a share of fat-free mass in adults (DXA): roughly 4.5 %. */
const BONE_SHARE = 0.045;

/**
 * Index comparisons from InBody scans (or tape estimates for body fat), oldest and latest, in the
 * units of the reference data: % fat, and kg/m² of fat mass, lean soft tissue (DXA "lean", which
 * excludes bone) and arm + leg lean.
 */
function comparisons(scans: InBodyScan[], s: ReturnType<typeof bodyFatSeries>, heightCm: number) {
  const h2 = (heightCm / 100) ** 2;
  const sorted = [...scans].sort((a, b) => a.measured_at_local.localeCompare(b.measured_at_local));
  const recent = (pts: Pt[]) => {
    const v = recentAverage(pts);
    return v == null ? [] : [v];
  };
  // A recent average of one scale's readings: the latest scale with this value (devices read differently).
  const fromScans = (f: (v: Record<string, number>) => number | null) => {
    const withV = sorted.map((x) => ({ x, v: f(x.values) })).filter((o): o is { x: InBodyScan; v: number } => o.v != null && o.v > 0);
    const source = withV[withV.length - 1]?.x.source;
    return recent(withV.filter((o) => o.x.source === source).map((o) => ({ t: parseLocal(o.x.measured_at_local), v: o.v })));
  };
  const index = (v: number) => `${v.toFixed(1)} kg/m²`;
  const out = [
    {
      metric: "pbf",
      label: "Body fat",
      values: s.measured.length ? fromScans((v) => v.pbf) : recent(s.navy),
      show: (v: number) => `${v.toFixed(1)} %`,
      note: s.measured.length ? "From your scans." : "From your Navy tape estimates.",
    },
    {
      metric: "fmi",
      label: "Fat mass index",
      values: s.fatMeasured.length
        ? fromScans((v) => (v.body_fat_mass_kg ? v.body_fat_mass_kg / h2 : null))
        : recent(s.fatEstimated.map((p) => ({ t: p.t, v: p.v / h2 }))),
      show: index,
      note: "Fat mass ÷ height².",
    },
    {
      metric: "lmi",
      label: "Lean mass index",
      values: fromScans((v) => {
        // Fat-free mass, unambiguous; "lean body mass" columns are fat-free mass on some exports and soft lean on others.
        const ffm = v.fat_free_mass_kg ?? v.lean_body_mass_kg;
        return ffm ? (ffm * (1 - BONE_SHARE)) / h2 : null;
      }),
      show: index,
      note: "Lean mass without bone ÷ height², to match DXA: your scans' fat-free mass less about 4.5 % for bone.",
    },
    {
      metric: "almi",
      label: "Arm and leg lean index",
      values: fromScans((v) => {
        const parts = ["lean_right_arm_kg", "lean_left_arm_kg", "lean_right_leg_kg", "lean_left_leg_kg"].map((k) => v[k]);
        return parts.every((x) => x > 0) ? parts.reduce((a, b) => a + b, 0) / h2 : null;
      }),
      show: index,
      note: "Lean mass of both arms and legs ÷ height², the usual measure of muscle on the limbs.",
    },
  ];
  return out.filter((c) => c.values.length > 0);
}

/** Over the chosen range, how the change in weight divided into fat and lean: 7-day averages of the
 *  latest scale's readings at each end (one device only, as devices read differently). */
function WhereTheWeightWent({ scans, range, unit }: { scans: InBodyScan[]; range?: Range; unit: "kg" | "lb" }) {
  const usable = scans.filter((x) => x.values.fat_free_mass_kg != null && x.values.body_fat_mass_kg != null);
  const source = usable[usable.length - 1]?.source;
  const mine = usable.filter((x) => x.source === source && (!range || inRange(x.measured_at_local, range)));
  const pts = (k: string) => mine.map((x) => ({ t: parseLocal(x.measured_at_local), v: x.values[k] }));
  const split = weightSplit(pts("fat_free_mass_kg"), pts("body_fat_mass_kg"));
  if (!usable.length) return null;
  if (!split) {
    // The first and last weeks' averages (mid-week) need two weeks between them: ~20 days of readings.
    const start = mine.length ? parseLocal(mine[0].measured_at_local) : null;
    const ready = start && new Date(+start + 20 * 86400000);
    return (
      <section className="card">
        <h2 className="section-title">Where the weight went</h2>
        <p className="muted small">
          How much of your weight change was fat and how much lean, from the average of the first week's readings and the last week's. It needs
          readings from one scale spanning about three weeks in the chosen range
          {ready ? `: with regular weigh-ins it fills in around ${ready.toLocaleDateString(undefined, { month: "short", day: "numeric" })}.` : "; there are none in this range."}
        </p>
      </section>
    );
  }
  const total = split.lean + split.fat;
  const show = (kg: number) => `${kg > 0 ? "+" : kg < 0 ? "−" : ""}${Math.abs(toUnit(kg, unit)).toFixed(1)} ${unit}`;
  const day = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const perWeek = (kg: number) => `${show(kg / split.weeks)}/wk`;
  const steady = Math.abs(total) < 0.5;
  const sameWay = Math.sign(split.fat) === Math.sign(split.lean);
  const summary = steady
    ? "Weight about steady."
    : sameWay
      ? `${Math.round((split.fat / total) * 100)}% of the ${total < 0 ? "loss" : "gain"} was fat.`
      : `Fat ${split.fat < 0 ? "down" : "up"}, lean ${split.lean < 0 ? "down" : "up"}.`;
  return (
    <section className="card">
      <h2 className="section-title">Where the weight went</h2>
      <div className="stats-row compact">
        {[
          ["Weight", total],
          ["Fat", split.fat],
          ["Lean", split.lean],
        ].map(([label, kg]) => (
          <div key={label as string} className="stat">
            <div className="stat-value">{show(kg as number)}</div>
            <div className="stat-label">
              {label} · {perWeek(kg as number)}
            </div>
          </div>
        ))}
      </div>
      <p>{summary}</p>
      <p className="muted small">
        From {day(split.from)} to {day(split.to)}, comparing the average of the first week's
        readings ({split.n[0]}) with the last week's ({split.n[1]}), so day-to-day water swings mostly cancel. Pick a cut or gain goal above to see that phase.
      </p>
    </section>
  );
}
