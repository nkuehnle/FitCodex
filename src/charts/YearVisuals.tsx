import type { ReactNode } from "react";
import type { ChartTheme } from "./theme";

/** The pictures on the year's cards. All are drawn 324 units wide and scaled to `width`, so they
 *  look the same on the page and in a shared image. */
const W = 324;
const MONTHS = "JFMAMJJASOND";
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export interface VisualProps {
  theme: ChartTheme;
  width: number;
  /** Room for it, in pixels. */
  height: number;
  hide: boolean;
}

function Frame({ width, h, label, children }: { width: number; h: number; label: string; children: ReactNode }) {
  return (
    <svg
      width={width}
      height={(width / W) * h}
      viewBox={`0 0 ${W} ${h}`}
      role="img"
      aria-label={label}
      fontFamily="system-ui, sans-serif"
      style={{ display: "block" }}
    >
      {children}
    </svg>
  );
}

/** A square share image has little height left under the text. */
const isWide = ({ width, height }: VisualProps) => width > 600 && height < width;

function Legend({ items, y, theme }: { items: [string, string][]; y: number; theme: ChartTheme }) {
  return (
    <>
      {items.map(([name, color], i) => (
        <g key={name} transform={`translate(${i * 76} ${y})`}>
          <rect width={8} height={8} y={-8} rx={2} fill={color} />
          <text x={12} fontSize={10} fill={theme.muted}>
            {name}
          </text>
        </g>
      ))}
    </>
  );
}

export interface Tile {
  label: string;
  value: string;
  note?: string;
  color: string;
  /** Still shown when exact numbers are hidden. */
  open?: boolean;
  onClick?: () => void;
}

/** The whole year at a glance: one colored tile per subject. */
export function Tiles({ tiles, ...v }: VisualProps & { tiles: Tile[] }) {
  const wide = isWide(v);
  const [w, h, gap] = [(W - 8) / 2, wide ? 42 : 64, 8];
  return (
    <Frame width={v.width} h={Math.ceil(tiles.length / 2) * (h + gap) - gap} label="Overview">
      {tiles.map((t, i) => {
        const last = i === tiles.length - 1 && i % 2 === 0;
        const value = v.hide && !t.open ? t.value.replace(/[\d.,]+/, "•••") : t.value;
        return (
          <g
            key={t.label}
            transform={`translate(${(i % 2) * (w + gap)} ${Math.floor(i / 2) * (h + gap)})`}
            onClick={t.onClick}
            onKeyDown={(e) => e.key === "Enter" && t.onClick?.()}
            role={t.onClick && "button"}
            tabIndex={t.onClick && 0}
            aria-label={`${t.label}: ${value}${t.note ? `, ${t.note}` : ""}`}
            style={{ cursor: t.onClick && "pointer" }}
          >
            <rect width={last ? W : w} height={h} rx={10} fill={t.color} />
            <text x={10} y={wide ? 14 : 17} fontSize={wide ? 9 : 10.5} fill="#ffffff" fillOpacity={0.9}>
              {t.label}
            </text>
            <text x={10} y={wide ? 33 : 38} fontSize={wide ? 17 : 19} fontWeight={700} fill="#ffffff">
              {cut(value, 15)}
            </text>
            {t.note && !(v.hide && /\d/.test(t.note)) && (
              <text
                x={wide ? (last ? W : w) - 10 : 10}
                y={wide ? 14 : 54}
                textAnchor={wide ? "end" : "start"}
                fontSize={wide ? 9 : 10.5}
                fill="#ffffff"
                fillOpacity={0.9}
              >
                {cut(t.note, wide ? 29 - t.label.length : 26)}
              </text>
            )}
          </g>
        );
      })}
    </Frame>
  );
}

/** Workouts per month next to the year before. */
export function MonthBars({ year, now, before, ...v }: VisualProps & { year: number; now: number[]; before: number[] }) {
  const { theme } = v;
  const compare = before.some((n) => n > 0);
  const [top, base] = [14, isWide(v) ? 130 : 170];
  const max = Math.max(1, ...now, ...before);
  const slot = W / 12;
  const bw = compare ? 10 : 16;
  const bar = (x: number, n: number, fill: string) => {
    const h = (n / max) * (base - top);
    const r = Math.min(4, h);
    return n > 0 && <path d={`M${x} ${base}v${r - h}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} fill={fill} />;
  };
  return (
    <Frame width={v.width} h={base + (compare ? 38 : 18)} label={`Workouts per month: ${now.join(", ")}`}>
      {now.map((n, i) => {
        const x = i * slot + (slot - (compare ? 2 * bw + 2 : bw)) / 2;
        return (
          <g key={i}>
            {compare && bar(x, before[i], theme.gridStrong)}
            {bar(compare ? x + bw + 2 : x, n, theme.line)}
            {n > 0 && !v.hide && (
              <text
                x={(compare ? x + bw + 2 : x) + bw / 2}
                y={base - (n / max) * (base - top) - 4}
                textAnchor="middle"
                fontSize={9.5}
                fill={theme.text}
              >
                {n}
              </text>
            )}
            <text x={i * slot + slot / 2} y={base + 13} textAnchor="middle" fontSize={10} fill={theme.muted}>
              {MONTHS[i]}
            </text>
          </g>
        );
      })}
      <line x2={W} y1={base} y2={base} stroke={theme.gridStrong} />
      {compare && (
        <Legend
          theme={theme}
          y={base + 34}
          items={[
            [String(year - 1), theme.gridStrong],
            [String(year), theme.line],
          ]}
        />
      )}
    </Frame>
  );
}

/** Heavy things to pass on the way up, in tonnes (approximate). */
export const LANDMARKS: [string, number][] = [
  ["an elephant", 6],
  ["a loaded semi-truck", 36],
  ["a blue whale", 150],
  ["the Space Station", 420],
  ["a loaded Airbus A380", 575],
  ["a Falcon Heavy at liftoff", 1420],
  ["a Space Shuttle at liftoff", 2040],
  ["a Saturn V at liftoff", 2950],
  ["the Eiffel Tower", 10100],
];

/** The weight moved adding up through the year, past the landmarks it reached. */
export function VolumeClimb({ year, days, ...v }: VisualProps & { year: number; days: [string, number][] }) {
  const { theme } = v;
  const [top, base] = [16, isWide(v) ? 140 : 190];
  const start = Date.UTC(year, 0, 1);
  const x = (date: string) => ((Date.parse(date) - start) / 864e5 / 366) * W;
  const total = days.reduce((n, d) => n + d[1], 0);
  const y = (kg: number) => base - (kg / total) * (base - top);
  let sum = 0;
  const points = days.map(([d, kg]) => [x(d), y((sum += kg))]);
  const line = `M0 ${base}${points.map(([a, b]) => `L${a.toFixed(1)} ${b.toFixed(1)}`).join("")}`;
  const end = points[points.length - 1];
  // The biggest ones, far enough apart for their names.
  const passed: [string, number, number][] = [];
  for (const [name, t] of [...LANDMARKS].reverse()) {
    const at = y(t * 1000);
    if (t * 1000 <= total && base - at > 18 && passed.every((p) => at - p[1] > 18))
      passed.push([name, at, points.find((p) => p[1] <= at + 1e-9)?.[0] ?? W]);
  }
  return (
    <Frame width={v.width} h={base + 18} label="Weight moved, adding up through the year">
      <path d={`${line}V${base}Z`} fill={theme.line} opacity={0.14} />
      {passed.map(([name, at, cross]) => {
        // On the side of the crossing with more room, where the line isn't.
        const left = cross > W / 2;
        return (
          <g key={name}>
            <line x2={W} y1={at} y2={at} stroke={theme.muted} strokeWidth={1} strokeDasharray="5 4" opacity={0.7} />
            <text x={left ? 0 : W} y={left ? at - 4 : at + 11} textAnchor={left ? "start" : "end"} fontSize={10} fill={theme.text}>
              {name}
            </text>
          </g>
        );
      })}
      <path d={line} fill="none" stroke={theme.line} strokeWidth={2} strokeLinejoin="round" />
      {passed.map(([name, at, cross]) => (
        <circle key={name} cx={cross} cy={at} r={4} fill={theme.line} stroke={theme.surface} strokeWidth={2} />
      ))}
      {end && <circle cx={Math.min(end[0], W - 6)} cy={end[1]} r={5} fill={theme.line} stroke={theme.surface} strokeWidth={2} />}
      <line x2={W} y1={base} y2={base} stroke={theme.gridStrong} />
      {[...MONTHS].map((m, i) => (
        <text key={i} x={(i + 0.5) * (W / 12)} y={base + 13} textAnchor="middle" fontSize={10} fill={theme.muted}>
          {m}
        </text>
      ))}
    </Frame>
  );
}

export interface Row {
  name: string;
  /** At the end of the row. */
  value: string;
  /** Beside the name. */
  note?: string;
  /** 0–1 of the row's length. */
  size: number;
}

/** Named rows, longest first. With `scale`, each is a place on a full track instead of a bar. */
export function Rows({ rows, scale, ...v }: VisualProps & { rows: Row[]; scale?: { mid: string; ends: [string, string] } }) {
  const { theme } = v;
  const step = isWide(v) ? 31 : 40;
  const full = W - 46;
  const h = rows.length * step;
  return (
    <Frame width={v.width} h={h + (scale ? 16 : 0)} label={rows.map((r) => `${r.name}: ${r.value}`).join(", ")}>
      {scale && <line x1={full / 2} x2={full / 2} y1={14} y2={h} stroke={theme.gridStrong} strokeDasharray="5 4" />}
      {rows.map((r, i) => {
        const y = i * step + 17;
        const w = Math.max(6, r.size * full);
        return (
          <g key={r.name}>
            <text y={y - 5} fontSize={11.5} fill={theme.text} stroke={theme.surface} strokeWidth={3} paintOrder="stroke">
              {cut(r.name, r.note && !v.hide ? 31 : 46)}
            </text>
            {r.note && !v.hide && (
              <text
                x={full}
                y={y - 5}
                textAnchor="end"
                fontSize={10}
                fill={theme.muted}
                stroke={theme.surface}
                strokeWidth={3}
                paintOrder="stroke"
              >
                {r.note}
              </text>
            )}
            {scale && <rect y={y} width={full} height={8} rx={4} fill={theme.line} opacity={0.18} />}
            <path d={`M0 ${y}h${w - 4}q4 0 4 4t-4 4H0z`} fill={theme.line} />
            {scale && <circle cx={w} cy={y + 4} r={6} fill={theme.line} stroke={theme.surface} strokeWidth={2} />}
            {!v.hide && (
              <text x={scale ? W : w + 6} y={y + 8} textAnchor={scale ? "end" : "start"} fontSize={12} fontWeight={650} fill={theme.text}>
                {r.value}
              </text>
            )}
          </g>
        );
      })}
      {scale && (
        <g fontSize={10} fill={theme.muted}>
          <text y={h + 10}>{scale.ends[0]}</text>
          <text x={full / 2} y={h + 10} textAnchor="middle">
            {scale.mid}
          </text>
          <text x={full} y={h + 10} textAnchor="end">
            {scale.ends[1]}
          </text>
        </g>
      )}
    </Frame>
  );
}

/** Twelve little calendars with the days trained filled in. */
export function YearDays({ year, trained, off, ...v }: VisualProps & { year: number; trained: string[]; off: string[] }) {
  const { theme } = v;
  const cols = isWide(v) ? 6 : 4;
  const [cell, mw] = cols === 6 ? [6.6, W / 6] : [10.2, W / 4];
  const mh = 6 * cell + 20;
  const [did, away] = [new Set(trained), new Set(off)];
  const h = (12 / cols) * mh;
  return (
    <Frame width={v.width} h={h + 14} label={`${trained.length} days trained`}>
      {[...MONTHS].map((_, m) => {
        const first = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7; // Monday first
        const count = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
        return (
          <g key={m} transform={`translate(${(m % cols) * mw} ${Math.floor(m / cols) * mh})`}>
            <text y={9} fontSize={10} fill={theme.muted}>
              {new Date(Date.UTC(year, m, 1)).toLocaleString(undefined, { month: "short", timeZone: "UTC" })}
            </text>
            {Array.from({ length: count }, (_, i) => {
              const date = `${year}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
              const fill = did.has(date) ? theme.line : away.has(date) ? theme.muted : theme.grid;
              return (
                <rect
                  key={i}
                  x={((first + i) % 7) * cell}
                  y={13 + Math.floor((first + i) / 7) * cell}
                  width={cell - 1.6}
                  height={cell - 1.6}
                  rx={2}
                  fill={fill}
                />
              );
            })}
          </g>
        );
      })}
      <Legend
        theme={theme}
        y={h + 11}
        items={[["trained", theme.line], ...(off.length ? [["time off", theme.muted] as [string, string]] : [])]}
      />
    </Frame>
  );
}
