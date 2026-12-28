import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import type { InBodyField, InBodyScan } from "../api";
import { usePrefs } from "../App";
import { TimeSeriesChart, type Band, type Series } from "../charts/TimeSeriesChart";
import { useChartTheme } from "../charts/theme";
import type { Range } from "../charts/RangePicker";
import { bodyFatSeries, recentAverage, type Pt } from "../bodyfat";
import { parseLocal, toUnit } from "../format";
import { ShareButton } from "../share/ShareDialog";
import { useStored } from "../useStored";

const axis = (v: number) => String(Number(v.toFixed(1)));

/** What the lean, muscle and fat plot's smoothing is remembered under, in either unit. */
export const MASS_KEY = "Lean, muscle and fat mass";

const UNITS: Record<string, string> = { pct: "%", l: "L", kcal: "kcal", ohm: "Ω", bpm: "bpm", years: "years" };

/** Values some scales give as a mass (or litres) and others as a % of body weight: one plot each. */
const PCT_OF: Record<string, string> = { smm_kg: "skeletal_muscle_pct", total_body_water_l: "body_water_pct", protein_kg: "protein_pct" };

const TISSUES = ["Lean", "Muscle", "Fat"] as const;
type Tissue = (typeof TISSUES)[number];

type Values = Record<string, number>;
interface Plot {
  id: string;
  title: string;
  unit: string;
  height: number;
  series: Series[];
  /** The other unit's name when the plot has both forms ("lb" or "L"). */
  raw?: string;
}

/** Mass or % of body weight. */
export function UnitToggle({ raw, pct, onChange }: { raw: string; pct: boolean; onChange: (pct: boolean) => void }) {
  return (
    <div className="segmented small" style={{ marginBottom: 0 }}>
      <button className={!pct ? "active" : ""} onClick={() => onChange(false)}>
        {raw}
      </button>
      <button className={pct ? "active" : ""} onClick={() => onChange(true)}>
        %
      </button>
    </div>
  );
}

/** A dropdown of checkboxes; stays open while you tick, and closes on a tap outside. */
function MultiSelect({ label, options, chosen, onChange }: { label: string; options: { id: string; title: string }[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const names = options.filter((o) => chosen.includes(o.id)).map((o) => o.title);
  return (
    <div className="multi-select" ref={box}>
      <button className="select" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{names.length > 1 ? `${names[0]} + ${names.length - 1} more` : (names[0] ?? label)}</span>
        <span className="muted">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="multi-select-list">
          {options.map((o) => (
            <label key={o.id} className="check">
              <input
                type="checkbox"
                checked={chosen.includes(o.id)}
                onChange={(e) => onChange(options.map((x) => x.id).filter((id) => (id === o.id ? e.target.checked : chosen.includes(id))))}
              />
              {o.title}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Body composition over time, as many plots as you pick: lean, muscle and fat (scans and tape
 *  estimates), and anything else your scans measure, as a mass or a % of body weight. */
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
  /** Told when the lean, muscle and fat plot's smoothing changes. */
  onMassView: (v: unknown) => void;
}) {
  const { unit } = usePrefs();
  const theme = useChartTheme();
  const [storedPlots, setPlots] = useStored<string[]>("fitledger.body.compPlots", ["mass"]);
  // Body fat % was its own plot, and so were the % forms.
  const plots = [
    ...new Set(storedPlots.map((id) => (id === "fat" ? "mass" : (Object.keys(PCT_OF).find((k) => PCT_OF[k] === id) ?? id)))),
  ];
  /** The plots shown in %. */
  const [inPct, setInPct] = useStored<string[]>("fitledger.body.compPercent", []);
  const [tissues, setTissues] = useStored<Tissue[]>("fitledger.body.compTissues", [...TISSUES]);
  const toggleTissue = (x: Tissue) => {
    const next = tissues.includes(x) ? tissues.filter((y) => y !== x) : [...tissues, x];
    if (next.length) setTissues(next);
  };
  const kg = (pts: Pt[]) => pts.map((p) => ({ t: p.t, v: toUnit(p.v, unit) }));
  const fromScans = (f: (v: Values) => number | null | undefined): Pt[] =>
    scans.flatMap((x) => {
      const v = f(x.values);
      return v == null || !Number.isFinite(v) ? [] : [{ t: parseLocal(x.measured_at_local), v }];
    });
  const share = (v: Values, k: string) => (v[k] != null && v.weight_kg > 0 ? (v[k] / v.weight_kg) * 100 : null);
  const mass = (v: Values, pct: string) => (v[pct] != null && v.weight_kg > 0 ? (v[pct] / 100) * v.weight_kg : null);

  // One colour per tissue (as in the segmental charts), lighter for tape estimates.
  const [lean, fat, muscle, amber, pink] = theme.categorical;
  const lighter = (c: string) => d3.color(c)!.brighter(0.9).formatHex();
  const massPct = inPct.includes("mass");
  const tape = [...s.navy, ...s.logged].sort((a, b) => +a.t - +b.t);
  const lines: (Series & { tissue: Tissue })[] = massPct
    ? [
        { tissue: "Lean", id: "ffm", label: "Lean (scans)", points: fromScans((v) => (v.pbf != null ? 100 - v.pbf : share(v, "fat_free_mass_kg"))), color: lean },
        { tissue: "Lean", id: "lean", label: "Lean (estimate)", points: tape.map((p) => ({ t: p.t, v: 100 - p.v })), color: lighter(lean) },
        { tissue: "Muscle", id: "smm", label: "Muscle (scans)", points: fromScans((v) => share(v, "smm_kg") ?? v.skeletal_muscle_pct), color: muscle },
        { tissue: "Muscle", id: "smm-est", label: "Muscle (estimate)", points: tape.map((p) => ({ t: p.t, v: (100 - p.v) * s.muscleShare })), color: lighter(muscle) },
        { tissue: "Fat", id: "inbody", label: "Fat (scans)", points: fromScans((v) => v.pbf ?? share(v, "body_fat_mass_kg")), color: fat },
        { tissue: "Fat", id: "navy", label: "Fat (Navy, tape)", points: s.navy, color: lighter(fat) },
        { tissue: "Fat", id: "rfm", label: "Fat (RFM, waist)", points: s.rfm, color: pink },
        { tissue: "Fat", id: "logged", label: "Fat (logged)", points: s.logged, color: amber, style: "points" },
      ]
    : [
        {
          tissue: "Lean",
          id: "ffm",
          label: "Lean (scans)",
          points: kg(fromScans((v) => v.fat_free_mass_kg ?? (v.body_fat_mass_kg != null ? v.weight_kg - v.body_fat_mass_kg : null))),
          color: lean,
        },
        { tissue: "Lean", id: "lean", label: "Lean (estimate)", points: kg(s.leanEstimated), color: lighter(lean) },
        { tissue: "Muscle", id: "smm", label: "Muscle (scans)", points: kg(fromScans((v) => v.smm_kg ?? mass(v, "skeletal_muscle_pct"))), color: muscle },
        { tissue: "Muscle", id: "smm-est", label: "Muscle (estimate)", points: kg(s.smmEstimated), color: lighter(muscle) },
        { tissue: "Fat", id: "bfm", label: "Fat (scans)", points: kg(fromScans((v) => v.body_fat_mass_kg ?? mass(v, "pbf"))), color: fat },
        { tissue: "Fat", id: "bfm-est", label: "Fat (estimate)", points: kg(s.fatEstimated), color: lighter(fat) },
      ];
  const main: Plot = {
    id: "mass",
    title: massPct ? "Lean, muscle and fat %" : "Lean, muscle and fat mass",
    unit: massPct ? "%" : unit,
    height: 280,
    raw: unit,
    series: lines.filter((l) => tissues.includes(l.tissue) && l.points.length),
  };
  // Every other value your scans have; segments have their own card.
  const paired = Object.values(PCT_OF);
  const has = (c: string) => scans.some((x) => x.values[c] != null);
  const others = fields
    .filter((f) => f.column !== "pbf" && !paired.includes(f.column) && !/^(lean|fat)_(right|left|trunk)/.test(f.column) && (has(f.column) || has(PCT_OF[f.column])))
    .map((f): Plot => {
      const c = f.column;
      const twoForms = c in PCT_OF || (f.unit === "kg" && c !== "weight_kg");
      const pct = twoForms && inPct.includes(c);
      const points = pct
        ? fromScans((v) => v[PCT_OF[c]] ?? share(v, c))
        : // A litre of water weighs a kilo.
          fromScans((v) => v[c] ?? mass(v, PCT_OF[c]));
      const rawUnit = f.unit === "kg" ? unit : (UNITS[f.unit] ?? "");
      return {
        id: c,
        title: f.label,
        unit: pct ? "%" : rawUnit,
        height: 220,
        raw: twoForms ? rawUnit : undefined,
        series: [{ id: c, label: f.label, points: f.unit === "kg" && !pct ? kg(points) : points }],
      };
    });
  const all = [main, ...others];
  const shown = all.filter((p) => plots.includes(p.id));
  return (
    <section className="card">
      <div className="title-row">
        <h2 className="section-title">Body composition</h2>
        {scans.length > 0 && <ShareButton kind="inbody" />}
      </div>
      <MultiSelect
        label="Choose plots"
        options={all.map((p) => ({ id: p.id, title: p.id === "mass" ? "Lean, muscle and fat" : p.title }))}
        chosen={plots}
        onChange={setPlots}
      />
      {shown.map((p) => (
        <div key={p.id}>
          <div className="section-label">{p.title}</div>
          {p.raw && (
            <div className="row small" style={{ marginTop: 0 }}>
              <UnitToggle
                raw={p.raw}
                pct={inPct.includes(p.id)}
                onChange={(on) => setInPct(on ? [...inPct.filter((x) => x !== p.id), p.id] : inPct.filter((x) => x !== p.id))}
              />
              {p.id === "mass" &&
                TISSUES.map((x) => (
                  <button key={x} className={tissues.includes(x) ? "chip-btn active" : "chip-btn"} aria-pressed={tissues.includes(x)} onClick={() => toggleTissue(x)}>
                    {x}
                  </button>
                ))}
            </div>
          )}
          {p.series.length ? (
            <TimeSeriesChart
              title={p.title}
              settingsKey={p.id === "mass" ? MASS_KEY : undefined}
              series={p.series}
              unit={p.unit}
              bands={bands}
              height={p.height}
              yFormat={p.raw ? axis : undefined}
              range={range}
              onView={p.id === "mass" ? onMassView : undefined}
            />
          ) : (
            <p className="muted small">
              {needsProfile
                ? "Set sex and height under Data & metrics › Body, then log waist and neck there (or add a body-composition scan)."
                : "Log waist and neck under Data & metrics › Body with a weigh-in the same week, or add a body-composition scan."}
            </p>
          )}
        </div>
      ))}
      {tape.length > 0 && plots.includes("mass") && (
        <p className="muted small">
          Estimates use your body fat % from the tape (or logged) and your weight then: lean is the rest, and muscle = lean ×{" "}
          {Math.round(s.muscleShare * 100)} %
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
  const scanFfm = fromScans((v) => {
    // Fat-free mass, unambiguous; "lean body mass" columns are fat-free mass on some exports and soft lean on others.
    const ffm = v.fat_free_mass_kg ?? (v.body_fat_mass_kg != null ? v.weight_kg - v.body_fat_mass_kg : v.lean_body_mass_kg);
    return ffm ? (ffm * (1 - BONE_SHARE)) / h2 : null;
  });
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
      // The reference is DXA lean mass, which leaves out bone: compared without it, shown with it
      // (both sides scale alike, so the percentile is the same).
      metric: "lmi",
      label: "Fat-free mass index (FFMI)",
      values: scanFfm.length ? scanFfm : recent(s.leanEstimated.map((p) => ({ t: p.t, v: (p.v * (1 - BONE_SHARE)) / h2 }))),
      show: (v: number) => index(v / (1 - BONE_SHARE)),
      note: `Everything but fat ÷ height², from your ${scanFfm.length ? "scans" : "tape estimates"}. The reference group's lean mass is measured without bone, so about 4.5 % is added to it for bone.`,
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
