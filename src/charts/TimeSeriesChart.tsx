import * as d3 from "d3";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ShareButton } from "../share/ShareDialog";
import { SPAN_MAX, autoSpan, loess, spanMax } from "./loess";
import { inRange, isoDate, type Range } from "./RangePicker";
import { offBands, useTimeOff } from "../timeOff";
import { useChartTheme, type ChartTheme } from "./theme";

export interface Point {
  t: Date;
  v: number;
}

export interface Series {
  id: string;
  label: string;
  points: Point[];
  /** Defaults to the theme line color (first series) or categorical slots. */
  color?: string;
  /** "points": draw markers only (e.g. InBody weights on the bodyweight chart). */
  style?: "line" | "points";
}

export interface Band {
  start: Date;
  end: Date | null;
  label: string;
  lane: "program" | "nutrition" | "off";
}

export interface Marker {
  t: Date;
  v: number;
  label: string;
}

/** A target range fanning out from a starting value (see `goalCorridors`). Rates are per day. */
export interface CorridorBand {
  from: Date;
  to: Date;
  v0: number;
  lo: number;
  hi: number;
  /** Half-height at the start: 0 for a wedge, more for a band. */
  half: number;
  label: string;
}

/** A level that a stretch of points didn't beat (see `plateaus`). */
export interface PlateauLine {
  from: Date;
  to: Date;
  v: number;
}

export interface TimeSeriesProps {
  series: Series[];
  /** Target ranges drawn behind the lines (the bodyweight goal's rate). */
  corridors?: CorridorBand[];
  /** What the corridors are, written in the plot (default "Goal pace (target rate)"). */
  corridorLabel?: string;
  /** Plateaus drawn as dashed levels (exercise charts). */
  plateaus?: PlateauLine[];
  /** Appended to y labels, e.g. "lb". */
  unit?: string;
  yFormat?: (v: number) => string;
  markers?: Marker[];
  bands?: Band[];
  height?: number;
  /** Fixed width (for image export); otherwise fills the container. */
  width?: number;
  theme?: ChartTheme;
  /** Hide y values (sharing). */
  hideNumbers?: boolean;
  /** Controlled smoothing; when omitted the chart shows its own toggle. */
  smooth?: { on: boolean; span: number };
  showControls?: boolean;
  /** Include zero on the y axis (counts, volume). */
  zero?: boolean;
  /** A dashed target line, always in view. */
  goalLine?: number;
  /** Values above 0 and below 0 mean different things (surplus/deficit): keep 0 centred and
   *  color the two sides with the diverging pair, labelled. */
  diverging?: { aboveLabel: string; belowLabel: string };
  /** Gridline spacing in data units (e.g. 250 kcal); gridlines are dashed and labels thinned to fit. */
  yStep?: number;
  fontScale?: number;
  /** Card title when the chart is shared as an image (defaults to the first series' label). */
  title?: string;
  /** What its smoothing and phase choices are remembered under, when not the title. */
  settingsKey?: string;
  /** Show a Share button (off where the card already shares this chart). */
  share?: boolean;
  /** Only points in this range are drawn. */
  range?: Range;
  /** Touch drags move the readout instead of scrolling (full screen). */
  scrub?: boolean;
  /** Told the chart's own smoothing and phase choices, so a share button outside it can match. */
  onView?: (v: { smooth: { on: boolean; span: number }; showBands: boolean }) => void;
}

/** Raw vs Trend is remembered per chart (by `chartKey`) across restarts. A chart you haven't
 *  set yet starts from the old app-wide choice. */
const SMOOTH_KEY = "fitledger.chart.trend";
function storedTrend(chart: string): boolean {
  try {
    return (localStorage.getItem(`${SMOOTH_KEY}:${chart}`) ?? localStorage.getItem(SMOOTH_KEY)) === "1";
  } catch {
    return false;
  }
}

/** The Smoothing slider's position is remembered per chart too. Until you move it, a chart starts
 * from the old app-wide position, else `autoSpan` for its number of points. */
const SPAN_KEY = "fitledger.chart.span";
const SPAN_STEP = 1 / 600;
function storedSpan(chart: string): number | null {
  try {
    const raw = localStorage.getItem(`${SPAN_KEY}:${chart}`) ?? localStorage.getItem(SPAN_KEY);
    const v = raw === null ? NaN : Number(raw);
    return Number.isFinite(v) ? Math.min(SPAN_MAX, Math.max(0, v)) : null;
  } catch {
    return null;
  }
}

/** The smoothing a chart (by title) uses for a series of this many points. */
export function chartSpan(chart: string, points: number): number {
  return Math.min(spanMax(points), storedSpan(chart) ?? autoSpan(points));
}

/** The Phases checkbox, remembered per chart. */
const PHASES_KEY = "fitledger.chart.phases";
function storedPhases(chart: string): boolean {
  try {
    return localStorage.getItem(`${PHASES_KEY}:${chart}`) !== "0";
  } catch {
    return true;
  }
}

const DAY = 86_400_000;
/** Room for the words "Time off" above the plot. */
const OFF_LABEL = 50;

/** Which chart this is, for remembering its smoothing: its settings key, its title, else its series. */
const chartKey = (p: TimeSeriesProps) => p.settingsKey ?? p.title ?? p.series.map((s) => s.label).join("+");

export function TimeSeriesChart(all: TimeSeriesProps) {
  const { range, ...rest } = all;
  const props: TimeSeriesProps = range
    ? { ...rest, series: rest.series.map((s) => ({ ...s, points: s.points.filter((p) => inRange(isoDate(p.t), range)) })) }
    : rest;
  const key = chartKey(props);
  const [smoothOn, setSmoothOnState] = useState(() => storedTrend(key));
  const setSmoothOn = (on: boolean) => {
    setSmoothOnState(on);
    try {
      localStorage.setItem(`${SMOOTH_KEY}:${key}`, on ? "1" : "0");
    } catch {
      // Storage unavailable: the choice lasts until the chart closes.
    }
  };
  const [chosenSpan, setSpanState] = useState(() => storedSpan(key));
  const setSpan = (v: number) => {
    setSpanState(v);
    try {
      localStorage.setItem(`${SPAN_KEY}:${key}`, String(v));
    } catch {
      // Storage unavailable: the choice lasts until the chart closes.
    }
  };
  // Same chart component showing another chart (e.g. another metric): load that chart's choice.
  useEffect(() => {
    setSmoothOnState(storedTrend(key));
    setSpanState(storedSpan(key));
    setShowBandsState(storedPhases(key));
  }, [key]);
  const dragging = useRef(false);
  // The slider stays hidden until asked for, so scrolling past a chart can't change it by accident.
  const [adjusting, setAdjusting] = useState(false);
  const [showBands, setShowBandsState] = useState(() => storedPhases(key));
  const setShowBands = (on: boolean) => {
    setShowBandsState(on);
    try {
      localStorage.setItem(`${PHASES_KEY}:${key}`, on ? "1" : "0");
    } catch {
      // Storage unavailable: the choice lasts until the chart closes.
    }
  };
  const [full, setFull] = useState(false);
  const points = Math.max(0, ...props.series.filter((s) => s.style !== "points").map((s) => s.points.length));
  const maxSpan = spanMax(points);
  const span = Math.min(maxSpan, chosenSpan ?? autoSpan(points));
  const smooth = props.smooth ?? { on: smoothOn, span };
  const controls = props.showControls ?? !props.smooth;
  const hasLine = props.series.some((s) => s.style !== "points" && s.points.length > 2);
  const hasData = props.series.some((s) => s.points.length > 0);
  const timeOff = useTimeOff();
  const times = props.series.flatMap((s) => s.points.map((p) => p.t.getTime()));
  // Time off isn't a phase: it's always shaded, so a gap or a dip explains itself.
  const off = offBands(timeOff, d3.min(times) ?? Infinity, d3.max(times) ?? -Infinity);
  const bands = [...((showBands && props.bands) || []), ...off];
  const { onView } = props;
  useEffect(() => onView?.({ smooth, showBands }), [onView, smooth.on, smooth.span, showBands]);

  const toolbar = (inFull: boolean) => (
    <div className="chart-controls">
      {controls && hasLine && (
        <div className="segmented small">
          <button className={!smooth.on ? "active" : ""} onClick={() => setSmoothOn(false)}>
            Raw
          </button>
          <button className={smooth.on ? "active" : ""} onClick={() => setSmoothOn(true)}>
            Trend
          </button>
        </div>
      )}
      {controls && smooth.on && hasLine && !adjusting && (
        <button className="button small" aria-expanded={false} onClick={() => setAdjusting(true)}>
          Smooth {(span * 100).toFixed(1)}% ▾
        </button>
      )}
      {controls && smooth.on && hasLine && adjusting && (
        <label className="span-slider small muted">
          Smooth
          <input
            type="range"
            min={0}
            max={maxSpan}
            step={SPAN_STEP}
            value={span}
            onChange={(e) => !dragging.current && setSpan(Number(e.target.value))}
            {...sidewaysDrag(maxSpan, setSpan, dragging)}
          />
          <SpanInput value={span} max={maxSpan} onChange={setSpan} />
          <button className="button small" onClick={() => setAdjusting(false)}>
            Done ▴
          </button>
        </label>
      )}
      {controls && (props.bands?.length ?? 0) > 0 && (
        <label className="check small muted">
          <input type="checkbox" checked={showBands} onChange={(e) => setShowBands(e.target.checked)} />
          Phases
        </label>
      )}
      {hasData && props.share !== false && (
        <ShareButton icon kind="chart" title={props.title ?? props.series[0]?.label ?? "Chart"} chart={{ ...props, smooth, bands }} />
      )}
      {hasData && !inFull && (
        <button className="icon-btn chart-expand" title="Full screen" aria-label="Full screen" onClick={() => setFull(true)}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      )}
    </div>
  );
  const body = (height?: number) => (
    <>
      {props.series.length > 1 && <Legend series={props.series} theme={props.theme} />}
      <TimeSeriesSvg {...props} height={height ?? props.height} smooth={smooth} bands={bands} scrub={height !== undefined} />
    </>
  );

  return (
    <div className="chart">
      {toolbar(false)}
      {body()}
      {full && <FullscreenChart onClose={() => setFull(false)} toolbar={toolbar(true)} render={body} />}
    </div>
  );
}

/**
 * Android's WebView drops the drag on a native slider that's been turned on its side (the
 * sideways full-screen chart): only the first touch lands. When the slider is taller than it is
 * wide, follow the finger here instead, along its length (the overlay turns clockwise, so its
 * left end is at the top). The slider's own change events are ignored meanwhile (`dragging`), as
 * they still come, from the wrong position.
 */
function sidewaysDrag(max: number, onChange: (v: number) => void, dragging: { current: boolean }) {
  const follow = (e: React.PointerEvent<HTMLInputElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    onChange(Math.round((f * max) / SPAN_STEP) * SPAN_STEP);
  };
  const sideways = (e: React.PointerEvent<HTMLInputElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return r.height > r.width;
  };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLInputElement>) => {
      if (!sideways(e)) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragging.current = true;
      follow(e);
    },
    onPointerMove: (e: React.PointerEvent<HTMLInputElement>) => {
      if (dragging.current) follow(e);
    },
    onPointerUp: (e: React.PointerEvent<HTMLInputElement>) => {
      if (dragging.current) follow(e);
    },
    // Let any last change event from the slider go by before listening again.
    onLostPointerCapture: () => setTimeout(() => (dragging.current = false), 50),
  };
}

/** The smoothing as a typed percentage. Follows the slider, except while you're typing in it. */
function SpanInput({ value, max, onChange }: { value: number; max: number; onChange: (v: number) => void }) {
  const shown = (value * 100).toFixed(1);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    const v = Number(text);
    if (text.trim() !== "" && Number.isFinite(v)) onChange(Math.min(max, Math.max(0, v / 100)));
  };
  return (
    <span className="span-value">
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={+(max * 100).toFixed(1)}
        step={0.1}
        aria-label="Smoothing percent"
        value={draft ?? shown}
        onChange={(e) => {
          setDraft(e.target.value);
          commit(e.target.value);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      %
    </span>
  );
}

/** Chart filling the window. On a phone held upright the overlay is turned sideways, so time runs
 *  along the long edge whatever the rotation lock says; "Upright" turns it back. */
function FullscreenChart({ onClose, toolbar, render }: { onClose: () => void; toolbar: ReactNode; render: (height: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [sideways, setSideways] = useState(true);
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth);
  // Android's back button closes the chart rather than leaving the page: opening adds a history
  // entry, and going back off it closes. Close goes back too, so the entry doesn't linger.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    history.pushState({ chartFull: true }, "");
    let popped = false;
    const pop = () => {
      popped = true;
      closeRef.current();
    };
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      if (!popped && history.state?.chartFull) history.back();
    };
  }, []);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver((e) => setHeight(Math.floor(e[0].contentRect.height)));
    ro.observe(box.current);
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const resize = () => setPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    // The page behind stays put while the chart is open.
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = overflow;
      ro.disconnect();
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
    };
  }, [onClose]);
  return createPortal(
    <div className={`chart-full${sideways && portrait ? " sideways" : ""}`} role="dialog" aria-modal="true">
      <div className="chart-full-head">
        {toolbar}
        <div className="chart-full-actions">
          {portrait && (
            <button className="button small" onClick={() => setSideways(!sideways)}>
              {sideways ? "Upright" : "Sideways"}
            </button>
          )}
          <button className="button small" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <div className="chart-full-body" ref={box}>
        {height > 0 && render(Math.max(160, height - 40))}
      </div>
    </div>,
    document.body,
  );
}

function Legend({ series, theme }: { series: Series[]; theme?: ChartTheme }) {
  const auto = useChartTheme();
  const t = theme ?? auto;
  return (
    <div className="chart-legend small">
      {series.map((s, i) => (
        <span key={s.id}>
          <i className={s.style === "points" ? "dot" : "line"} style={{ background: seriesColor(s, i, t) }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function seriesColor(s: Series, i: number, t: ChartTheme): string {
  return s.color ?? (i === 0 ? t.line : t.categorical[(i - 1) % t.categorical.length]);
}

/** The plot itself; exported for image rendering. */
export function TimeSeriesSvg(props: TimeSeriesProps & { smooth: { on: boolean; span: number } }) {
  const auto = useChartTheme();
  const theme = props.theme ?? auto;
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [measured, setMeasured] = useState(600);
  const width = props.width ?? measured;
  const height = props.height ?? 240;
  const fs = props.fontScale ?? 1;
  const gid = "ts" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [hover, setHover] = useState<{ x: number; y: number; t: Date; rows: { label: string; v: number; color: string }[] } | null>(null);

  useEffect(() => {
    if (props.width || !wrap.current) return;
    const ro = new ResizeObserver((e) => setMeasured(Math.max(240, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [props.width]);

  const fmt = props.yFormat ?? ((v: number) => d3.format(",.4~r")(v));
  // Right margin fits the widest y label (labels sit on the right).
  const labelChars = useMemo(() => {
    const vals = props.series.flatMap((s) => s.points.map((p) => p.v));
    if (!vals.length) return 6;
    const [lo, hi] = d3.extent(vals) as [number, number];
    const ticks = d3
      .scaleLinear()
      .domain([props.zero ? Math.min(0, lo) : lo, hi])
      .nice(5)
      .ticks(5);
    return Math.max(...ticks.map((t) => fmt(t).length)) + (props.unit ? props.unit.length + 1 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.series, props.unit, props.zero]);
  // Phase names sit in a strip above the plot (a row per lane), and legends in a row under the
  // dates, so neither covers the data.
  const lanes = (["program", "nutrition", "off"] as const).filter((l) => props.bands?.some((b) => b.lane === l));
  const legendH = props.corridors?.length || props.diverging ? 16 * fs : 0;
  const margin = {
    top: lanes.length ? (4 + 13 * lanes.length) * fs : 12 * fs,
    right: props.hideNumbers ? 12 * fs : (labelChars * 6.6 + 14) * fs,
    bottom: 24 * fs + legendH,
    left: 8 * fs,
  };

  const model = useMemo(() => {
    const all = props.series.flatMap((s) => s.points);
    if (all.length === 0) return null;
    const [t0, t1] = d3.extent(all, (p) => p.t) as [Date, Date];
    const tPad = t0.getTime() === t1.getTime() ? DAY : 0;
    const x = d3
      .scaleTime()
      .domain([new Date(t0.getTime() - tPad), new Date(t1.getTime() + tPad)])
      .range([margin.left, width - margin.right]);
    const smoothed = props.series.map((s) => {
      if (!props.smooth.on || s.style === "points" || s.points.length < 4) return null;
      const xs = s.points.map((p) => p.t.getTime() / DAY);
      return loess(
        xs,
        s.points.map((p) => p.v),
        props.smooth.span,
      );
    });
    let [y0, y1] = d3.extent(all, (p) => p.v) as [number, number];
    // Make room for the visible part of each corridor, but never so much that the data is squashed.
    const room = (y1 - y0 || 1) * 0.25;
    let [c0, c1] = [y0, y1];
    for (const c of props.corridors ?? []) {
      const [a, b] = [Math.max(+c.from, +t0), Math.min(+c.to, +t1)];
      if (b <= a) continue;
      for (const t of [a, b]) {
        const days = (t - +c.from) / DAY;
        c0 = Math.min(c0, c.v0 - c.half + c.lo * days);
        c1 = Math.max(c1, c.v0 + c.half + c.hi * days);
      }
    }
    y0 = Math.max(c0, y0 - room);
    y1 = Math.min(c1, y1 + room);
    if (props.zero) y0 = Math.min(0, y0);
    if (props.goalLine != null) {
      y0 = Math.min(y0, props.goalLine);
      y1 = Math.max(y1, props.goalLine);
    }
    if (props.diverging) {
      let m = Math.max(Math.abs(y0), Math.abs(y1)) || 1;
      if (props.yStep) m = Math.ceil(m / props.yStep) * props.yStep;
      y0 = -m;
      y1 = m;
    }
    if (y0 === y1) {
      y0 -= 1;
      y1 += 1;
    }
    const y = d3
      .scaleLinear()
      .domain([y0, y1])
      .nice(props.yStep ? 1 : 5)
      .range([height - margin.bottom, margin.top]);
    return { x, y, smoothed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.series, props.corridors, props.smooth.on, props.smooth.span, width, height, props.zero, props.goalLine, props.diverging, props.yStep, props.hideNumbers, fs]);

  if (!model) {
    return (
      <div ref={wrap} className="chart-empty muted small" style={{ height }}>
        No data in this range.
      </div>
    );
  }
  const { x, y, smoothed } = model;
  // Diverging pair (validated palette): blue above 0, red below.
  const div = props.diverging ? { above: theme.categorical[0], below: theme.categorical[7] } : null;
  const zeroAt = div ? (y(0) - margin.top) / (height - margin.top - margin.bottom) : 0;
  const [d0, d1] = x.domain();
  const spanDays = (d1.getTime() - d0.getTime()) / DAY;
  // "Time off" is written above each grey stretch, unless the one before is too close for it to fit.
  const offLabels = new Set<Band>();
  let labelledTo = -Infinity;
  for (const b of props.bands ?? []) {
    if (b.lane !== "off" || x(b.start) < labelledTo) continue;
    offLabels.add(b);
    labelledTo = x(b.start) + OFF_LABEL * fs;
  }
  const years = d3.timeYear.range(d3.timeYear.ceil(d0), d1);
  const months = d3.timeMonth.range(d3.timeMonth.ceil(d0), d1).filter((m) => m.getMonth() !== 0);
  // Sparse x labels: years over long ranges, months when zoomed in.
  const xLabels: { t: Date; text: string }[] =
    spanDays > 420
      ? years.map((t) => ({ t, text: d3.timeFormat("%Y")(t) }))
      : spanDays > 60
        ? d3.timeMonth
            .range(d3.timeMonth.ceil(d0), d1)
            .filter((_, i, a) => a.length <= 8 || i % Math.ceil(a.length / 8) === 0)
            .map((t) => ({ t, text: t.getMonth() === 0 ? d3.timeFormat("%Y")(t) : d3.timeFormat("%b")(t) }))
        : x.ticks(Math.max(2, Math.floor(width / 110))).map((t) => ({ t, text: d3.timeFormat("%b %-d")(t) }));
  const yTicks = props.yStep
    ? d3.range(Math.ceil(y.domain()[0] / props.yStep) * props.yStep, y.domain()[1] + 1e-9, props.yStep)
    : y.ticks(5);
  // With a fixed step, label every n-th line so labels stay ≥ 18px apart (always including 0).
  const labelEvery = props.yStep ? Math.max(1, Math.ceil(18 / Math.abs(y(0) - y(props.yStep)))) : 1;
  const line = d3
    .line<[number, number]>()
    .x((d) => d[0])
    .y((d) => d[1]);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    // In the sideways full-screen overlay (turned a quarter clockwise) time runs down the screen.
    const turned = !!svgRef.current!.closest(".chart-full.sideways");
    const px = (turned ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width) * width;
    const t = x.invert(px);
    const rows: { label: string; v: number; color: string }[] = [];
    let nearest: Point | null = null;
    props.series.forEach((s, si) => {
      if (s.points.length === 0) return;
      const i = d3.bisector((p: Point) => p.t).center(s.points, t);
      const p = s.points[i];
      if (Math.abs(x(p.t) - px) > 40) return;
      const v = smoothed[si] ? smoothed[si]![i] : p.v;
      if (!nearest) nearest = { t: p.t, v };
      rows.push({ label: s.label, v, color: seriesColor(s, si, theme) });
    });
    const n = nearest as Point | null;
    setHover(n ? { x: x(n.t), y: y(n.v), t: n.t, rows } : null);
  }

  return (
    <div ref={wrap} className="chart-plot" style={{ position: "relative" }}>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: "block", width: props.width ? width : "100%", height: "auto", touchAction: props.scrub ? "none" : "pan-y" }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        fontFamily="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
      >
        {props.bands?.map((b, i) => {
          const a = Math.max(x(b.start), margin.left);
          const z = Math.min(x(b.end ?? d1), width - margin.right);
          if (z <= a) return null;
          const lane = { program: 0, nutrition: 1, off: 2 }[b.lane];
          // Only label bands wide enough for their name; time off is short, so its name may run past it.
          const room = b.lane === "off" ? offLabels.has(b) : z - a > b.label.length * 6 * fs + 8;
          return (
            <g key={i}>
              <rect x={a} width={z - a} y={margin.top} height={height - margin.top - margin.bottom} fill={theme.band[lane]} />
              {room && (
                <text
                  x={b.lane === "off" ? Math.min(a + 1, width - margin.right - OFF_LABEL * fs) : a + 4}
                  y={(13 + 13 * lanes.indexOf(b.lane)) * fs}
                  fontSize={10 * fs}
                  fill={theme.muted}
                >
                  {b.label}
                </text>
              )}
              <title>{b.label}</title>
            </g>
          );
        })}
        {months.map((m) => (
          <line key={+m} x1={x(m)} x2={x(m)} y1={margin.top} y2={height - margin.bottom} stroke={theme.grid} strokeDasharray="2 4" />
        ))}
        {years.map((yv) => (
          <line key={+yv} x1={x(yv)} x2={x(yv)} y1={margin.top} y2={height - margin.bottom} stroke={theme.gridStrong} />
        ))}
        {yTicks.map((v) => (
          <g key={v}>
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(v)}
              y2={y(v)}
              stroke={props.yStep ? theme.gridStrong : theme.grid}
              strokeDasharray={props.yStep ? "3 4" : undefined}
            />
            {!props.hideNumbers && (!props.yStep || Math.round(v / props.yStep) % labelEvery === 0) && (
              <text x={width - margin.right + 8 * fs} y={y(v)} dy="0.32em" fontSize={11 * fs} fill={theme.muted}>
                {fmt(v)}
                {props.unit ? ` ${props.unit}` : ""}
              </text>
            )}
          </g>
        ))}
        {xLabels.map((l) => (
          <text key={+l.t} x={x(l.t)} y={height - legendH - 6 * fs} fontSize={11 * fs} fill={theme.muted} textAnchor="middle">
            {l.text}
          </text>
        ))}

        {Boolean(props.corridors?.length || props.plateaus?.length) && (
          <clipPath id={`${gid}-plot`}>
            <rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} />
          </clipPath>
        )}
        {props.corridors?.map((c, i) => {
          const days = (+c.to - +c.from) / DAY;
          const [xa, xb] = [x(c.from), x(c.to)];
          return (
            <g key={i} clipPath={`url(#${gid}-plot)`}>
              <path
                d={`M${xa},${y(c.v0 + c.half)} L${xb},${y(c.v0 + c.half + c.hi * days)} L${xb},${y(c.v0 - c.half + c.lo * days)} L${xa},${y(c.v0 - c.half)} Z`}
                fill={theme.categorical[2]}
                fillOpacity={0.08}
                stroke={theme.categorical[2]}
                strokeOpacity={0.35}
                strokeWidth={0.75 * fs}
                strokeDasharray={`${4 * fs} ${3 * fs}`}
              >
                <title>{c.label}</title>
              </path>
            </g>
          );
        })}
        {/* Labelled in the plot itself, so exported images say what the band is. */}
        {Boolean(props.corridors?.length) && (
          <text x={margin.left} y={height - 4 * fs} fontSize={11 * fs} fill={theme.muted}>
            <tspan fill={theme.categorical[2]} fillOpacity={0.6}>
              ▬
            </tspan>{" "}
            {props.corridorLabel ?? "Goal pace (target rate)"}
          </text>
        )}

        {div && (
          <>
            <defs>
              <linearGradient id={`${gid}-line`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={margin.top} y2={height - margin.bottom}>
                <stop offset={zeroAt} stopColor={div.above} />
                <stop offset={zeroAt} stopColor={div.below} />
              </linearGradient>
            </defs>
            {/* A clear, solid zero line. */}
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(0)}
              y2={y(0)}
              stroke={theme.text}
              strokeOpacity={0.75}
              strokeWidth={1.5 * fs}
            />
            <text x={width - margin.right} y={height - 4 * fs} fontSize={11 * fs} fill={theme.muted} textAnchor="end">
              <tspan fill={div.above}>■</tspan> {props.diverging!.aboveLabel} ↑ <tspan fill={div.below}>■</tspan>{" "}
              {props.diverging!.belowLabel} ↓
            </text>
          </>
        )}
        {props.series.map((s, si) => {
          const color = div && s.style !== "points" ? `url(#${gid}-line)` : seriesColor(s, si, theme);
          // Diverging charts shade the area between the line and 0 in the side's color.
          const shade = (vals: number[]) =>
            div ? (
              <path
                d={d3
                  .area<[number, number]>()
                  .x((d) => d[0])
                  .y0(y(0))
                  .y1((d) => d[1])(s.points.map((p, i) => [x(p.t), y(vals[i])]))!}
                fill={`url(#${gid}-line)`}
                opacity={0.18}
              />
            ) : null;
          const pts: [number, number][] = s.points.map((p) => [x(p.t), y(p.v)]);
          const sm = smoothed[si];
          if (s.style === "points") {
            return (
              <g key={s.id}>
                {pts.map(([px, py], i) => (
                  <rect
                    key={i}
                    x={px - 4}
                    y={py - 4}
                    width={8}
                    height={8}
                    transform={`rotate(45 ${px} ${py})`}
                    fill={theme.surface}
                    stroke={color}
                    strokeWidth={2}
                  />
                ))}
              </g>
            );
          }
          // A marker on every point: hollow when there's room, small solid dots when dense. Dense
          // dots sit on a faint line, or they vanish into it.
          const gap = (width - margin.left - margin.right) / Math.max(1, pts.length - 1);
          if (sm) {
            // Readings with room between them are hollow markers over the trend (under it they
            // vanish where the trend passes close); dense ones are faint dots beneath it.
            // Typical spacing (the median gap), so a tight cluster in a long range counts as dense.
            const sparse = (d3.median(pts.slice(1).map(([px], i) => px - pts[i][0])) ?? gap) >= 7.5;
            const dots = pts.map(([px, py], i) =>
              sparse ? (
                <circle key={i} cx={px} cy={py} r={3 * fs} fill={theme.surface} stroke={color} strokeWidth={1.5 * fs} />
              ) : (
                <circle key={i} cx={px} cy={py} r={2.5 * fs} fill={color} opacity={0.35} />
              ),
            );
            return (
              <g key={s.id}>
                {shade(sm)}
                {!sparse && dots}
                <path
                  d={line(s.points.map((p, i) => [x(p.t), y(sm[i])]))!}
                  fill="none"
                  stroke={color}
                  strokeWidth={2 * fs}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {sparse && dots}
              </g>
            );
          }
          const r = Math.max(2, Math.min(4, gap / 2.5)) * fs;
          const hollow = r >= 3 * fs;
          return (
            <g key={s.id}>
              {shade(s.points.map((p) => p.v))}
              <path
                d={line(pts)!}
                fill="none"
                stroke={color}
                strokeWidth={(hollow ? 2 : 1) * fs}
                strokeOpacity={hollow ? 1 : 0.4}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {pts.map(([px, py], i) => (
                <circle key={i} cx={px} cy={py} r={r} fill={hollow ? theme.surface : color} stroke={hollow ? color : "none"} strokeWidth={2 * fs} />
              ))}
            </g>
          );
        })}

        {props.goalLine != null && (
          <line
            x1={margin.left}
            x2={width - margin.right}
            y1={y(props.goalLine)}
            y2={y(props.goalLine)}
            stroke={theme.muted}
            strokeWidth={1.5 * fs}
            strokeDasharray={`${6 * fs} ${4 * fs}`}
          />
        )}

        {props.plateaus?.map((p, i) => {
          const [xa, xb] = [Math.max(x(p.from), margin.left), Math.min(x(p.to), width - margin.right)];
          if (xb <= xa) return null;
          return (
            <g key={i} clipPath={`url(#${gid}-plot)`}>
              <line x1={xa} x2={xb} y1={y(p.v)} y2={y(p.v)} stroke={theme.categorical[1]} strokeWidth={1.5 * fs} strokeDasharray={`${5 * fs} ${4 * fs}`}>
                <title>Plateau</title>
              </line>
            </g>
          );
        })}

        {props.markers?.map((m, i) => (
          <g key={i}>
            <path
              d={`M${x(m.t)},${y(m.v) - 9 * fs} l${4 * fs},${-6 * fs} h${-8 * fs} z`}
              fill={theme.categorical[3]}
              stroke={theme.surface}
              strokeWidth={1}
            >
              <title>{m.label}</title>
            </path>
          </g>
        ))}

        {hover && (
          <g pointerEvents="none">
            <line x1={hover.x} x2={hover.x} y1={margin.top} y2={height - margin.bottom} stroke={theme.muted} strokeOpacity={0.5} />
            <circle cx={hover.x} cy={hover.y} r={5} fill={theme.surface} stroke={hover.rows[0]?.color ?? theme.line} strokeWidth={2} />
          </g>
        )}
      </svg>
      {hover && (
        <div
          className="chart-tooltip"
          style={{
            left: `${(hover.x / width) * 100}%`,
            transform: hover.x > width * 0.6 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
          }}
        >
          <div className="muted">{d3.timeFormat("%a, %b %-d, %Y")(hover.t)}</div>
          {hover.rows.map((r) => (
            <div key={r.label}>
              {hover.rows.length > 1 && <i className="line" style={{ background: r.color }} />}
              <strong>
                {props.hideNumbers ? "•••" : fmt(r.v)}
                {props.unit && !props.hideNumbers ? ` ${props.unit}` : ""}
              </strong>
              {hover.rows.length > 1 && <span className="muted"> {r.label}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
