import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type YearRecap } from "../api";
import { navigate, usePrefs } from "../App";
import { BarChart } from "../charts/BarChart";
import { BodyMap } from "../charts/BodyMap";
import { useChartTheme, type ChartTheme } from "../charts/theme";
import { formatDate, formatDuration, formatVolume, formatWeight } from "../format";
import { ShareButton } from "../share/ShareDialog";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** An ordinary car. */
const CAR_KG = 1500;

interface Slide {
  title: string;
  /** The first one is the headline. */
  stats: { label: string; value: string }[];
  lines: string[];
  render?: (theme: ChartTheme, width: number, height: number, hide: boolean) => ReactNode;
}

/** The year to open on: last year through January, while this one has barely begun. */
export const recapYear = (d = new Date()) => (d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear());

export function slides(r: YearRecap, unit: "kg" | "lb", names: Record<string, string>): Slide[] {
  const n = (v: number) => Math.round(v).toLocaleString();
  const s = (v: number, one: string) => `${n(v)} ${one}${Math.round(v) === 1 ? "" : "s"}`;
  const t = r.totals;
  const top = (a: number[]) => a.indexOf(Math.max(...a));
  const more = r.before && t.workouts - r.before.workouts;
  const sameDate = r.year === new Date().getFullYear() ? ` by this date in ${r.year - 1}` : ` in ${r.year - 1}`;
  const muscles = [...r.muscles].sort((a, b) => b[1] - a[1]);
  const out: Slide[] = [
    {
      title: `${r.year} in training`,
      stats: [
        { label: t.workouts === 1 ? "workout" : "workouts", value: n(t.workouts) },
        ...(t.duration_s ? [{ label: "in the gym", value: `${n(t.duration_s / 3600)} h` }] : []),
      ],
      lines:
        more == null
          ? []
          : [more === 0 ? `Exactly as many as${sameDate}.` : `${n(Math.abs(more))} ${more > 0 ? "more" : "fewer"} than${sameDate}.`],
      render: (theme, width, height, hide) => (
        <BarChart
          bars={r.months.map((v, i) => ({ key: MONTHS[i], label: MONTHS[i][0], value: v, tooltip: MONTHS[i] }))}
          unit="workouts"
          theme={theme}
          width={width}
          height={Math.min(height, width * 0.6)}
          hideNumbers={hide}
          fontScale={width > 600 ? 2 : 1}
        />
      ),
    },
  ];
  if (t.volume_kg > 0)
    out.push({
      title: "Weight moved",
      stats: [
        { label: "in total", value: formatVolume(t.volume_kg, unit) },
        { label: "sets", value: n(t.sets) },
        { label: "reps", value: n(t.reps) },
      ],
      lines: t.volume_kg >= 2 * CAR_KG ? [`About as much as ${n(t.volume_kg / CAR_KG)} cars.`] : [],
    });
  if (r.heaviest)
    out.push({
      title: "Heaviest record",
      stats: [{ label: r.heaviest.name, value: `${formatWeight(r.heaviest.weight_kg, unit)} ${unit} × ${r.heaviest.reps}` }],
      lines: [formatDate(r.heaviest.date), `You set new records ${s(r.prs, "time")} this year.`],
    });
  if (r.improved.length)
    out.push({
      title: "Most improved",
      stats: [{ label: r.improved[0].name, value: `+${Math.round(r.improved[0].change * 100)}%` }],
      lines: [
        ...r.improved.slice(1).map((i) => `${i.name}: +${Math.round(i.change * 100)}%`),
        "Estimated strength, your first sessions of the year against your last.",
      ],
    });
  if (muscles.length)
    out.push({
      title: "Most trained",
      stats: [{ label: `${n(muscles[0][1])} sets`, value: names[muscles[0][0]] ?? muscles[0][0] }],
      lines: r.favorites.map(([name, sets]) => `${name}: ${n(sets)} sets`),
      render: (theme, _w, height, hide) => (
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
      title: "Showing up",
      stats: [{ label: "longest streak", value: s(r.longest_streak, "week") }],
      lines: [
        `Busiest month: ${MONTHS[top(r.months)]}, ${s(Math.max(...r.months), "workout")}.`,
        `Favorite day: ${WEEKDAYS[top(r.weekdays)]}.`,
        ...(r.days_off ? [`${s(r.days_off, "day")} of time off, and you came back.`] : []),
      ],
    });
  if (r.cardio.sessions)
    out.push({
      title: "Cardio",
      stats: [
        { label: r.cardio.sessions === 1 ? "session" : "sessions", value: n(r.cardio.sessions) },
        ...(r.cardio.duration_s ? [{ label: "time", value: formatDuration(r.cardio.duration_s) }] : []),
        ...(r.cardio.distance_m
          ? [
              {
                label: "distance",
                value: unit === "lb" ? `${n(r.cardio.distance_m / 1609.344)} mi` : `${n(r.cardio.distance_m / 1000)} km`,
              },
            ]
          : []),
      ],
      lines: [],
    });
  return out;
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
  const cards = r.totals.workouts ? slides(r, unit, names) : [];
  const go = (i: number) => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" });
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
          <section key={c.title} className="card year-card" aria-label={c.title}>
            <div className="title-row">
              <h2 className="section-title">{c.title}</h2>
              <ShareButton
                kind="visual"
                title={c.title}
                subtitle={i ? String(year) : ""}
                stats={c.stats}
                lines={c.lines}
                render={c.render}
              />
            </div>
            <div className="year-big">{c.stats[0].value}</div>
            <div className="muted">{c.stats[0].label}</div>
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
            {c.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {width > 0 && c.render && <div className="year-visual">{c.render(theme, Math.min(width - 36, 560), 240, false)}</div>}
          </section>
        ))}
      </div>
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
