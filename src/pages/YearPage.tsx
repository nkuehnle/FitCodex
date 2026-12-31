import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type YearRecap } from "../api";
import { navigate, usePrefs } from "../App";
import { BodyMap } from "../charts/BodyMap";
import { useChartTheme, type ChartTheme } from "../charts/theme";
import { MonthBars, Rows, Tiles, VolumeClimb, YearDays, type Tile, type VisualProps } from "../charts/YearVisuals";
import { ordinal, ProfileHint } from "../components/Standing";
import { formatDuration, formatVolume, formatWeight, toUnit } from "../format";
import { ShareButton } from "../share/ShareDialog";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** An ordinary car. */
const CAR_KG = 1500;

/** Each card's color: dark enough for white text, and its place in `ChartTheme.categorical` for charts. */
const COLORS = {
  overview: ["#5a4bd1", 6],
  workouts: ["#1f5fb8", 0],
  weight: ["#b4481c", 1],
  strongest: ["#8a5c00", 3],
  improved: ["#0f7a56", 2],
  muscles: ["#b32d2c", 7],
  days: ["#1b7a1b", 5],
  cardio: ["#a83a63", 4],
} as const;
type Kind = keyof typeof COLORS;

interface Slide {
  kind: Kind;
  title: string;
  /** The first one is the headline. */
  stats: { label: string; value: string }[];
  /** Short enough for one line of a shared image (about 55 characters). */
  lines: string[];
  /** How to read it; only on the page. */
  note?: string;
  render: (v: VisualProps) => ReactNode;
}

/** The year to open on: last year through January, while this one has barely begun. */
export const recapYear = (d = new Date()) => (d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear());

const plain = (name: string) => name.replace(/ \([^)]*\)$/, "");
const percent = (x: number) => `+${Math.round(x * 100)}%`;

/** "26th", "<5th" or ">95th" past the ends of the reference data, "~26th" on a rough conversion. */
export function rankText({ percentile: p, limits: [lo, hi], rough }: YearRecap["strongest"][number]): string {
  return p <= lo ? `<${ordinal(lo)}` : p >= hi ? `>${ordinal(hi)}` : `${rough ? "~" : ""}${ordinal(p)}`;
}

/** `open` jumps to another card from the overview. */
export function slides(r: YearRecap, unit: "kg" | "lb", names: Record<string, string>, open?: (kind: Kind) => void): Slide[] {
  const n = (v: number) => Math.round(v).toLocaleString();
  const s = (v: number, one: string) => `${n(v)} ${one}${Math.round(v) === 1 ? "" : "s"}`;
  const t = r.totals;
  const top = (a: number[]) => a.indexOf(Math.max(...a));
  const more = r.before && t.workouts - r.before.workouts;
  const sameDate = r.year === new Date().getFullYear() ? ` by this date in ${r.year - 1}` : ` in ${r.year - 1}`;
  const muscles = [...r.muscles].sort((a, b) => b[1] - a[1]);
  const distance = unit === "lb" ? `${n(r.cardio.distance_m / 1609.344)} mi` : `${n(r.cardio.distance_m / 1000)} km`;
  const moved = toUnit(t.volume_kg, unit);
  const best = r.strongest[0];
  // Below the table's lowest percentile the tier says more.
  const bestText = best && (best.percentile <= best.limits[0] ? best.tier : rankText(best));
  const out: Slide[] = [];

  out.push({
    kind: "workouts",
    title: "Workouts",
    stats: [
      { label: t.workouts === 1 ? "workout" : "workouts", value: n(t.workouts) },
      ...(t.duration_s ? [{ label: "in the gym", value: `${n(t.duration_s / 3600)} h` }] : []),
      ...(t.duration_s ? [{ label: "each, on average", value: formatDuration(Math.round(t.duration_s / t.workouts)) }] : []),
    ],
    lines:
      more == null
        ? []
        : [more === 0 ? `Exactly as many as${sameDate}.` : `${n(Math.abs(more))} ${more > 0 ? "more" : "fewer"} than${sameDate}.`],
    render: (v) => <MonthBars {...v} year={r.year} now={r.months} before={r.before_months} />,
  });
  if (t.volume_kg > 0)
    out.push({
      kind: "weight",
      title: "Weight moved",
      stats: [
        { label: "in total", value: formatVolume(t.volume_kg, unit) },
        { label: "sets", value: n(t.sets) },
        { label: "reps", value: n(t.reps) },
      ],
      lines: t.volume_kg >= 2 * CAR_KG ? [`About as much as ${n(t.volume_kg / CAR_KG)} cars.`] : [],
      render: (v) => <VolumeClimb {...v} year={r.year} days={r.trained} />,
    });
  if (best)
    out.push({
      kind: "strongest",
      title: "Strongest lifts",
      stats: [
        best.percentile <= best.limits[0]
          ? { label: plain(best.name), value: best.tier }
          : { label: `percentile, ${plain(best.name)}`, value: bestText },
      ],
      lines: ["vs competitive lifters, same sex, age and bodyweight"],
      note: `Your best set of the year on each lift, record or not. The middle competitor is already advanced. Machines and cables vary by gym, so they're left out.${r.strongest.some((x) => x.rough) ? " ~ is a rough conversion." : ""}`,
      render: (v) => (
        <Rows
          {...v}
          scale={{ mid: "middle competitor", ends: ["0", "100"] }}
          rows={r.strongest.map((x) => ({
            name: plain(x.name),
            note: `${formatWeight(x.weight_kg, unit)} ${unit} × ${x.reps}`,
            value: rankText(x),
            size: x.percentile / 100,
          }))}
        />
      ),
    });
  if (r.improved.length)
    out.push({
      kind: "improved",
      title: "Most improved",
      stats: [
        { label: plain(r.improved[0].name), value: percent(r.improved[0].change) },
        ...(r.prs ? [{ label: r.prs === 1 ? "new record" : "new records", value: n(r.prs) }] : []),
      ],
      lines: [],
      note: "Estimated strength, your first sessions of the year against your last.",
      render: (v) => (
        <Rows
          {...v}
          rows={r.improved.map((x) => ({ name: plain(x.name), value: percent(x.change), size: x.change / r.improved[0].change }))}
        />
      ),
    });
  if (muscles.length)
    out.push({
      kind: "muscles",
      title: "Most trained",
      stats: [{ label: `${n(muscles[0][1])} sets`, value: names[muscles[0][0]] ?? muscles[0][0] }],
      lines: r.favorites.slice(0, 2).map(([name, sets]) => `${plain(name)}: ${n(sets)} sets`),
      render: ({ theme, height, hide }) => (
        <BodyMap
          values={Object.fromEntries(r.muscles)}
          theme={theme}
          height={height}
          showLegend={false}
          muscleNames={names}
          hideNumbers={hide}
        />
      ),
    });
  if (t.workouts > 1)
    out.push({
      kind: "days",
      title: "Showing up",
      stats: [
        { label: "longest streak", value: s(r.longest_streak, "week") },
        { label: "favorite day", value: WEEKDAYS[top(r.weekdays)] },
      ],
      lines: r.days_off ? [`${s(r.days_off, "day")} of time off, and you came back.`] : [],
      render: (v) => <YearDays {...v} year={r.year} trained={r.trained.map((d) => d[0])} off={r.off} />,
    });
  if (r.cardio.sessions)
    out.push({
      kind: "cardio",
      title: "Cardio",
      stats: [
        { label: r.cardio.sessions === 1 ? "session" : "sessions", value: n(r.cardio.sessions) },
        ...(r.cardio.duration_s ? [{ label: "time", value: formatDuration(r.cardio.duration_s) }] : []),
        ...(r.cardio.distance_m ? [{ label: "distance", value: distance }] : []),
      ],
      lines: r.cardio.kinds.length > 1 ? r.cardio.kinds.slice(0, 2).map(([name, count]) => `${name}: ${s(count, "session")}`) : [],
      render: (v) => <MonthBars {...v} year={r.year} now={r.cardio.months} before={[]} />,
    });

  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumSignificantDigits: 3 });
  const tile = (kind: Kind, label: string, value: string, note?: string, open_ = false): Tile => ({
    label,
    value,
    note,
    color: COLORS[kind][0],
    open: open_,
    onClick: open && (() => open(kind)),
  });
  const tiles = [
    tile("workouts", "Workouts", n(t.workouts), t.duration_s ? `${n(t.duration_s / 3600)} h in the gym` : undefined, true),
    ...(t.volume_kg > 0 ? [tile("weight", "Weight moved", `${compact.format(moved)} ${unit}`, s(t.sets, "set"))] : []),
    ...(best ? [tile("strongest", "Strongest lift", bestText + (/\d/.test(bestText) ? " pct." : ""), plain(best.name))] : []),
    ...(r.improved.length ? [tile("improved", "Most improved", percent(r.improved[0].change), plain(r.improved[0].name))] : []),
    ...(muscles.length ? [tile("muscles", "Most trained", names[muscles[0][0]] ?? muscles[0][0], `${n(muscles[0][1])} sets`, true)] : []),
    ...(t.workouts > 1 ? [tile("days", "Longest streak", s(r.longest_streak, "week"), `Busiest: ${MONTHS[top(r.months)]}`, true)] : []),
    ...(r.cardio.sessions
      ? [tile("cardio", "Cardio", s(r.cardio.sessions, "session"), r.cardio.distance_m ? distance : undefined, true)]
      : []),
    ...(r.prs && r.improved.length ? [tile("improved", "New records", n(r.prs), undefined, true)] : []),
  ];
  return [
    {
      kind: "overview",
      title: `${r.year} in training`,
      stats: [{ label: t.days === 1 ? "day trained" : "days trained", value: n(t.days) }],
      lines: [],
      render: (v) => <Tiles {...v} tiles={tiles} />,
    },
    ...out,
  ];
}

/** The year as cards to swipe through, each one shareable. */
export default function YearPage({ year }: { year: number }) {
  const { unit } = usePrefs();
  const theme = useChartTheme();
  const [r, setR] = useState<YearRecap | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [at, setAt] = useState(0);
  const [width, setWidth] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAt(0);
    strip.current?.scrollTo({ left: 0 });
    api.yearRecap(year).then(setR);
    api.muscles().then((m) => setNames(Object.fromEntries(m.muscles.map((x) => [x.id, x.name]))));
  }, [year]);
  useEffect(() => {
    if (!strip.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.floor(e[0].contentRect.width)));
    ro.observe(strip.current);
    return () => ro.disconnect();
  }, [r]);
  if (!r) return null;
  const go = (i: number) => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" });
  const open = (kind: Kind) => go(cards.findIndex((c) => c.kind === kind));
  const cards: Slide[] = r.totals.workouts ? slides(r, unit, names, open) : [];
  const draw = (c: Slide, theme: ChartTheme, width: number, height: number, hide: boolean) =>
    c.render({ theme: { ...theme, line: theme.categorical[COLORS[c.kind][1]] }, width, height, hide });
  return (
    <div className="page year-page">
      <button className="back-link" onClick={() => navigate("/stats")}>
        ‹ Progress
      </button>
      <div className="title-row">
        <h1 className="page-title">Year in training</h1>
        <select className="select" aria-label="Year" value={year} onChange={(e) => navigate(`/stats/year/${e.target.value}`)}>
          {(r.years.includes(year) ? r.years : [year, ...r.years]).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {cards.length === 0 && <p className="empty">No workouts in {year}.</p>}
      <div
        className="year-strip"
        ref={strip}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {cards.map((c, i) => (
          <section key={c.kind} className="card year-card" aria-label={c.title}>
            <div className="year-hero" style={{ background: COLORS[c.kind][0] }}>
              <div className="title-row">
                <h2 className="section-title">{c.title}</h2>
                <ShareButton
                  kind="visual"
                  title={c.title}
                  subtitle={i ? String(year) : ""}
                  stats={c.stats}
                  lines={c.lines}
                  render={(theme, w, h, hide) => draw(c, theme, w, h, hide)}
                  accent={COLORS[c.kind][0]}
                />
              </div>
              <div className="year-big">{c.stats[0].value}</div>
              <div>{c.stats[0].label}</div>
              {c.stats.length > 1 && (
                <div className="stats-row">
                  {c.stats.slice(1).map((x) => (
                    <div key={x.label} className="stat">
                      <div className="stat-value">{x.value}</div>
                      <div className="stat-label">{x.label}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {c.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {width > 0 && <div className="year-visual">{draw(c, theme, Math.min(width - 30, 560), 240, false)}</div>}
            {c.note && <p className="muted small">{c.note}</p>}
          </section>
        ))}
      </div>
      {cards.length > 0 && r.strongest_missing === "profile" && <ProfileHint />}
      {cards.length > 0 && r.strongest_missing === "bodyweight" && (
        <p className="muted small">Log a weigh-in to see how your strongest lifts compare.</p>
      )}
      {cards.length > 1 && (
        <div className="year-nav">
          <button className="icon-btn" aria-label="Previous" disabled={at === 0} onClick={() => go(at - 1)}>
            ‹
          </button>
          <span className="muted small">
            {at + 1} of {cards.length}
          </span>
          <button className="icon-btn" aria-label="Next" disabled={at === cards.length - 1} onClick={() => go(at + 1)}>
            ›
          </button>
        </div>
      )}
    </div>
  );
}
