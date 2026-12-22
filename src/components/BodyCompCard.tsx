import { useState } from "react";
import * as d3 from "d3";
import type { InBodyField, InBodyScan } from "../api";
import { usePrefs } from "../App";
import { TimeSeriesChart, type Band, type Series } from "../charts/TimeSeriesChart";
import { useChartTheme } from "../charts/theme";
import type { Range } from "../charts/RangePicker";
import { bodyFatSeries, recentAverage, type Pt } from "../bodyfat";
import { parseLocal, toUnit } from "../format";
import { ShareButton } from "../share/ShareDialog";

const axis = (v: number) => String(Number(v.toFixed(1)));

/** The mass plot's title, which its smoothing is remembered under. */
export const MASS_TITLE = "Lean, muscle and fat mass";

/** Which plots the card shows, remembered on this device. */
const PLOTS_KEY = "fitledger.body.compPlots";
function storedPlots(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PLOTS_KEY) ?? "null");
    if (Array.isArray(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return ["fat", "mass"];
}

const UNITS: Record<string, string> = { pct: "%", l: "L", kcal: "kcal", ohm: "Ω", bpm: "bpm", years: "years" };

/** Body composition over time, as many plots as you pick: body fat % and lean, muscle and fat mass
 *  (scans and tape estimates), and anything else your scans measure. */
export function BodyCompCard({
  s,
  scans,
  fields,
  bands,
  range,
  needsProfile,
  onMassView,
}: {
  s: ReturnType<typeof bodyFatSeries>;
  scans: InBodyScan[];
  fields: InBodyField[];
  bands: Band[];
  range: Range;
  needsProfile: boolean;
  /** Told when the mass plot's smoothing changes. */
  onMassView: (v: unknown) => void;
}) {
  const { unit } = usePrefs();
  const theme = useChartTheme();
  const [plots, setPlotsState] = useState(storedPlots);
  const setPlots = (v: string[]) => {
    setPlotsState(v);
    try {
      localStorage.setItem(PLOTS_KEY, JSON.stringify(v));
    } catch {
      /* storage unavailable */
    }
  };
  const nonEmpty = (xs: Series[]) => xs.filter((x) => x.points.length);
  const kg = (pts: Pt[]) => pts.map((p) => ({ t: p.t, v: toUnit(p.v, unit) }));
  // One colour per tissue (as in the segmental charts), lighter for tape estimates.
  const [lean, fat, muscle] = theme.categorical;
  const lighter = (c: string) => d3.color(c)!.brighter(0.9).formatHex();
  const main = [
    {
      id: "fat",
      title: "Body fat %",
      unit: "%",
      height: 240,
      series: nonEmpty([
        { id: "inbody", label: "Scans", points: s.measured },
        { id: "navy", label: "Navy (tape)", points: s.navy },
        { id: "rfm", label: "RFM (waist)", points: s.rfm },
        { id: "logged", label: "Logged", points: s.logged, style: "points" },
      ]),
      empty: needsProfile
        ? "Set sex and height under Data & metrics › Body, then log waist and neck there (or add a body-composition scan)."
        : "Log waist and neck under Data & metrics › Body, or add a body-composition scan.",
    },
    {
      id: "mass",
      title: MASS_TITLE,
      unit: unit as string,
      height: 280,
      series: nonEmpty([
        { id: "ffm", label: "Lean (scans)", points: kg(s.leanMeasured), color: lean },
        { id: "lean", label: "Lean (estimate)", points: kg(s.leanEstimated), color: lighter(lean) },
        { id: "smm", label: "Muscle (scans)", points: kg(s.smm), color: muscle },
        { id: "smm-est", label: "Muscle (estimate)", points: kg(s.smmEstimated), color: lighter(muscle) },
        { id: "bfm", label: "Fat (scans)", points: kg(s.fatMeasured), color: fat },
        { id: "bfm-est", label: "Fat (estimate)", points: kg(s.fatEstimated), color: lighter(fat) },
      ]),
      empty: "Needs body fat readings and weigh-ins within a week of them.",
    },
  ];
  // Every other value your scans have; segments have their own card.
  const others = fields
    .filter((f) => f.column !== "pbf" && !/^(lean|fat)_(right|left|trunk)/.test(f.column) && scans.some((x) => x.values[f.column] != null))
    .map((f) => ({
      id: f.column,
      title: f.label,
      unit: f.unit === "kg" ? unit : (UNITS[f.unit] ?? ""),
      height: 220,
      series: [
        {
          id: f.column,
          label: f.label,
          points: scans
            .filter((x) => x.values[f.column] != null)
            .map((x) => ({ t: parseLocal(x.measured_at_local), v: f.unit === "kg" ? toUnit(x.values[f.column], unit) : x.values[f.column] })),
        },
      ] as Series[],
      empty: "",
    }));
  const all = [...main, ...others];
  const shown = plots.flatMap((id) => all.filter((p) => p.id === id));
  const rest = all.filter((p) => !plots.includes(p.id));
  return (
    <section className="card">
      <div className="title-row">
        <h2 className="section-title">Body composition</h2>
        {scans.length > 0 && <ShareButton kind="inbody" />}
      </div>
      {shown.map((p) => (
        <div key={p.id}>
          <div className="title-row">
            <div className="section-label">{p.title}</div>
            <button className="icon-btn" aria-label={`Remove ${p.title}`} title="Remove plot" onClick={() => setPlots(plots.filter((x) => x !== p.id))}>
              ×
            </button>
          </div>
          {p.series.length ? (
            <TimeSeriesChart
              title={p.title}
              series={p.series}
              unit={p.unit}
              bands={bands}
              height={p.height}
              yFormat={p.id === "fat" || p.id === "mass" ? axis : undefined}
              range={range}
              onView={p.id === "mass" ? onMassView : undefined}
            />
          ) : (
            <p className="muted small">{p.empty}</p>
          )}
        </div>
      ))}
      {rest.length > 0 && (
        <select className="select" aria-label="Add a plot" value="" onChange={(e) => setPlots([...plots, e.target.value])}>
          <option value="">+ Add a plot…</option>
          {rest.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      )}
      {s.leanEstimated.length > 0 && plots.includes("mass") && (
        <p className="muted small">
          Estimates use your weight at each tape measurement: lean = weight × (1 − body fat %), fat = weight × body fat %, and
          muscle = lean × {Math.round(s.muscleShare * 100)} %
          {s.muscleShareFromScans ? " (your skeletal muscle share of lean mass on your scans)" : " (a typical share; a scan calibrates it)"}.
          Lean mass includes water and glycogen, so expect noise.
        </p>
      )}
    </section>
  );
}

/** Bone mineral as a share of fat-free mass in adults (DXA): roughly 4.5 %. */
const BONE_SHARE = 0.045;

/**
 * Index comparisons from InBody scans (or tape estimates for body fat), oldest and latest, in the
 * units of the reference data: % fat, and kg/m² of fat mass, lean soft tissue (DXA "lean", which
 * excludes bone) and arm + leg lean.
 */
export function comparisons(scans: InBodyScan[], s: ReturnType<typeof bodyFatSeries>, heightCm: number) {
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
