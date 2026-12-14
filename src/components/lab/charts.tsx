"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { price, timestamp, usd } from "@/lib/lab/mock-data";
import { priceTicks, tickLabel } from "@/lib/lab/plan";

type Point = { at: string; value: number };

/** Width of an element, tracked with ResizeObserver. */
export function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/* -------------------------------------------------------------- sparkline */

/**
 * A smooth path through the points that never overshoots them: the
 * monotone cubic (Fritsch–Carlson), so the curve adds no peak or dip the
 * data doesn't have.
 */
export function monotonePath(pts: [number, number][]) {
  const n = pts.length;
  if (n < 3) return pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("");
  const h = pts.slice(1).map(([x], i) => x - pts[i][0]);
  const m = h.map((dx, i) => (dx ? (pts[i + 1][1] - pts[i][1]) / dx : 0));
  const t = pts.map((_, i) => {
    if (i === 0) return m[0];
    if (i === n - 1) return m[n - 2];
    const [h0, h1, s0, s1] = [h[i - 1], h[i], m[i - 1], m[i]];
    const p = h0 + h1 ? (s0 * h1 + s1 * h0) / (h0 + h1) : 0;
    return (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  });
  const f = (v: number) => +v.toFixed(2);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i],
      [x1, y1] = pts[i + 1],
      k = h[i] / 3;
    d += `C${f(x0 + k)},${f(y0 + t[i] * k)},${f(x1 - k)},${f(y1 - t[i + 1] * k)},${f(x1)},${f(y1)}`;
  }
  return d;
}

/**
 * Equity as a small chart. The dashed line is where it started; the curve
 * and the area between them are green above it and red below, and each dot
 * is a closed trade. When the data is live the end dot pulses, and the line
 * eases to each refresh.
 */
export function Sparkline({
  points,
  width = 120,
  height = 34,
  label,
  live = false,
}: {
  points: Point[];
  width?: number;
  height?: number;
  label: string;
  live?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values),
    max = Math.max(...values);
  const t0 = Date.parse(points[0].at),
    t1 = Math.max(Date.parse(points[points.length - 1].at), t0 + 1);
  const pad = 5;
  const x = (at: string) => ((Date.parse(at) - t0) / (t1 - t0)) * (width - pad * 2) + pad;
  const y = (v: number) => (max === min ? height / 2 : pad + ((max - v) / (max - min)) * (height - pad * 2));
  const xy = points.map((p) => [x(p.at), y(p.value)] as [number, number]);
  const line = monotonePath(xy);
  const base = y(points[0].value);
  const [lx, ly] = xy[xy.length - 1];
  const area = `${line}L${lx},${base}L${xy[0][0]},${base}Z`;
  const up = values[values.length - 1] >= values[0];
  return (
    <svg
      className={`lt-spark ${up ? "up" : "down"}${live ? " live" : ""}`}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <defs>
        <clipPath id={`${id}-gain`}>
          <rect x="0" y="0" width={width} height={base} />
        </clipPath>
        <clipPath id={`${id}-loss`}>
          <rect x="0" y={base} width={width} height={height - base} />
        </clipPath>
        <linearGradient id={`${id}-gain-fill`} x1="0" y1="0" x2="0" y2={base} gradientUnits="userSpaceOnUse">
          <stop offset="0" className="gain" stopOpacity="0.3" />
          <stop offset="1" className="gain" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id={`${id}-loss-fill`} x1="0" y1={base} x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0" className="loss" stopOpacity="0.02" />
          <stop offset="1" className="loss" stopOpacity="0.3" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id}-gain-fill)`} clipPath={`url(#${id}-gain)`} />
      <path d={area} fill={`url(#${id}-loss-fill)`} clipPath={`url(#${id}-loss)`} />
      <line className="base" x1={pad} x2={width - pad} y1={base} y2={base} />
      <path d={line} className="line gain" clipPath={`url(#${id}-gain)`} />
      <path d={line} className="line loss" clipPath={`url(#${id}-loss)`} />
      {xy.slice(1, -1).map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="1.9" className={`trade ${cy <= base ? "gain" : "loss"}`} />
      ))}
      <circle cx={lx} cy={ly} r="5.5" className="halo" />
      <circle cx={lx} cy={ly} r="2.75" className="dot" />
    </svg>
  );
}

/** A sparkline as wide as its column, for rows with room to spare. */
export function FluidSparkline({
  points,
  height = 38,
  label,
  live = false,
}: {
  points: Point[];
  height?: number;
  label: string;
  live?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(120);
  return (
    <div ref={ref} className="lt-spark-fluid">
      <Sparkline points={points} width={width} height={height} label={label} live={live} />
    </div>
  );
}

/* ------------------------------------------------------------ curve area */

/**
 * A strategy's equity as a full-width area in ink, drawn at the container's
 * real width: the picture on its follow card. The dashed line is where it
 * started, so above or below reads at a glance.
 */
export function CurveArea({
  points,
  height = 64,
  label,
}: {
  points: Point[];
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(280);
  if (points.length < 2) return <div ref={ref} className="lt-curve empty" style={{ height }} />;
  const values = points.map((p) => p.value);
  const min = Math.min(...values),
    max = Math.max(...values);
  const t0 = Date.parse(points[0].at),
    t1 = Math.max(Date.parse(points[points.length - 1].at), t0 + 1);
  const pad = 6;
  const x = (at: string) => ((Date.parse(at) - t0) / (t1 - t0)) * (width - pad * 2) + pad;
  const y = (v: number) =>
    max === min ? height / 2 : pad + ((max - v) / (max - min)) * (height - pad * 2);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const first = points[0],
    last = points[points.length - 1];
  return (
    <div ref={ref} className="lt-curve">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
        <path d={`${d}L${x(last.at)},${height}L${x(first.at)},${height}Z`} className="area" />
        <line x1={0} x2={width} y1={y(first.value)} y2={y(first.value)} className="start" />
        <path d={d} className="line" />
        <circle cx={x(last.at)} cy={y(last.value)} r="3.5" className="dot" />
      </svg>
    </div>
  );
}

/* ----------------------------------------------------------- price chart */

const utcDay = (t: number) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(t);

/**
 * A token's daily closes as a price chart, drawn at the container's real
 * width: a smooth violet line over a soft wash (the move's colour is in the
 * figures above it), hairline price lines with their prices on the right, and
 * the days below. A crosshair snaps to the close nearest the pointer, or steps
 * along with the arrow keys, and shows that day's close and its move since the
 * first day.
 */
export function PriceChart({
  points,
  height = 132,
  label,
}: {
  points: Point[];
  height?: number;
  label: string;
}) {
  const id = useId().replace(/:/g, "");
  const [ref, width] = useWidth<HTMLDivElement>(320);
  const [at, setAt] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const { ticks, decimals } = priceTicks(Math.min(...values), Math.max(...values));
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  // The prices take a gutter on the right as wide as the longest of them.
  const gutter = Math.max(...ticks.map((t) => tickLabel(t, decimals).length)) * 6.4 + 14;
  const right = Math.max(width - gutter, 80);
  const top = 8,
    bottom = height - 24;
  const t0 = Date.parse(points[0].at),
    t1 = Math.max(Date.parse(points[points.length - 1].at), t0 + 1);
  const x = (p: Point) => 4 + ((Date.parse(p.at) - t0) / (t1 - t0)) * (right - 12);
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (bottom - top);
  const xy = points.map((p) => [x(p), y(p.value)] as [number, number]);
  const line = monotonePath(xy);
  const [lx, ly] = xy[xy.length - 1];
  const area = `${line}L${lx},${bottom}L${xy[0][0]},${bottom}Z`;
  const mid = Math.floor((points.length - 1) / 2);
  const nearest = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    return xy.reduce((best, [cx], i) => (Math.abs(cx - px) < Math.abs(xy[best][0] - px) ? i : best), 0);
  };
  const hit = at === null ? null : points[at];
  const [px, py] = at === null ? [0, 0] : xy[at];
  const since = hit && at ? (hit.value / values[0] - 1) * 100 : null;
  const day = hit ? utcDay(Date.parse(hit.at)) : "";
  const last = points.length - 1;
  const summary = `${label}, last ${points.length} days: ${price(values[0])} to ${price(values[last])}; high ${price(Math.max(...values))}, low ${price(Math.min(...values))}`;
  return (
    <div ref={ref} className="lt-price-chart">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={summary}
        tabIndex={0}
        onPointerMove={(e) => setAt(nearest(e))}
        onPointerDown={(e) => setAt(nearest(e))}
        onPointerLeave={() => setAt(null)}
        onFocus={() => {
          setFocused(true);
          setAt((i) => i ?? last);
        }}
        onBlur={() => {
          setFocused(false);
          setAt(null);
        }}
        onKeyDown={(e) => {
          const from = at ?? last;
          const next =
            e.key === "ArrowLeft" ? from - 1 : e.key === "ArrowRight" ? from + 1 : e.key === "Home" ? 0 : e.key === "End" ? last : null;
          if (next === null) return;
          e.preventDefault();
          setAt(Math.min(Math.max(next, 0), last));
        }}
      >
        <defs>
          <linearGradient id={`${id}-wash`} x1="0" y1={Math.min(...xy.map(([, cy]) => cy))} x2="0" y2={bottom} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopOpacity="0.18" />
            <stop offset="1" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <line key={t} className="grid" x1={0} x2={right} y1={y(t)} y2={y(t)} />
        ))}
        <g className="ticks">
          {ticks.map((t) => (
            <text key={t} x={right + 8} y={y(t) + 4}>
              {tickLabel(t, decimals)}
            </text>
          ))}
        </g>
        <g className="days">
          <text x={xy[0][0]} y={height - 6} textAnchor="start">
            {utcDay(Date.parse(points[0].at))}
          </text>
          {right > 260 && (
            <text x={xy[mid][0]} y={height - 6} textAnchor="middle">
              {utcDay(Date.parse(points[mid].at))}
            </text>
          )}
          <text x={lx} y={height - 6} textAnchor="end">
            {utcDay(Date.parse(points[points.length - 1].at))}
          </text>
        </g>
        <path d={area} className="area" fill={`url(#${id}-wash)`} />
        <path d={line} className="line" pathLength={1} />
        <circle cx={lx} cy={ly} r="8" className="halo" />
        <circle cx={lx} cy={ly} r="4" className="end" />
        {hit && (
          <g className="cross">
            <line x1={px} x2={px} y1={top} y2={bottom} />
            <circle cx={px} cy={py} r="4.5" />
          </g>
        )}
      </svg>
      {hit && (
        <div
          className={`lt-price-tip${px > right / 2 ? " flip" : ""}`}
          style={{
            ...(px > right / 2 ? { right: width - px + 10 } : { left: px + 10 }),
            // Away from the line: below it when the close is high, above when low.
            ...(py < (top + bottom) / 2 ? { top: bottom - 44 } : { top: top - 2 }),
          }}
          aria-hidden
        >
          <strong className="lt-num">{price(hit.value)}</strong>
          <small>
            {day}
            {since !== null && <span className="lt-num"> · {`${since >= 0 ? "+" : ""}${since.toFixed(2)}%`}</span>}
          </small>
        </div>
      )}
      <span className="lt-price-live" aria-live="polite">
        {focused && hit ? `${day}: ${price(hit.value)}` : ""}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------ line chart */

export type Series = {
  id: string;
  label: string;
  points: Point[];
  className?: string;
  dashed?: boolean;
};

/** Equity lines on one scale, drawn at the container's real width. */
export function LineChart({
  series,
  height = 220,
  format = (v: number) => usd(v, 0),
  label,
}: {
  series: Series[];
  height?: number;
  format?: (value: number) => string;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const values = all.map((p) => p.value);
  const pad = Math.max((Math.max(...values) - Math.min(...values)) * 0.15, 1);
  const min = Math.min(...values) - pad,
    max = Math.max(...values) + pad;
  const times = all.map((p) => Date.parse(p.at));
  const t0 = Math.min(...times),
    t1 = Math.max(Math.max(...times), t0 + 86_400_000);
  const left = 58,
    right = 14,
    top = 12,
    bottom = 26;
  const w = Math.max(width, 240);
  const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (w - left - right);
  const y = (v: number) => top + ((max - v) / (max - min)) * (height - top - bottom);
  const day = 86_400_000;
  const step = Math.max(1, Math.ceil((t1 - t0) / day / Math.max(2, Math.floor(w / 110)))) * day;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / day) * day; t <= t1; t += step) ticks.push(t);
  const hoverT = hover === null ? null : t0 + ((hover - left) / (w - left - right)) * (t1 - t0);
  const valueAt = (s: Series, t: number) => {
    let v = s.points[0]?.value;
    for (const p of s.points) if (Date.parse(p.at) <= t) v = p.value;
    return v;
  };
  return (
    <div className="lt-chart" ref={ref}>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={label}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - box.left;
          setHover(px >= left && px <= w - right ? px : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 1, 2, 3].map((i) => {
          const v = min + ((max - min) * i) / 3;
          return (
            <g key={i} className="grid">
              <line x1={left} x2={w - right} y1={y(v)} y2={y(v)} />
              <text x={left - 8} y={y(v) + 4} textAnchor="end">
                {format(v)}
              </text>
            </g>
          );
        })}
        {ticks.map((t) => (
          <text key={t} className="axis" x={x(t)} y={height - 6} textAnchor="middle">
            {utcDay(t)}
          </text>
        ))}
        {series.map((s) => {
          // Equity holds between fills, so the line steps.
          const d = s.points
            .map((p, i) => {
              const px = x(Date.parse(p.at)),
                py = y(p.value);
              if (!i) return `M${px},${py}`;
              return `H${px}V${py}`;
            })
            .join("");
          return (
            <path
              key={s.id}
              d={d}
              className={`series ${s.className ?? ""} ${s.dashed ? "dashed" : ""}`}
            />
          );
        })}
        {hover !== null && hoverT !== null && (
          <g className="hover">
            <line x1={hover} x2={hover} y1={top} y2={height - bottom} />
            {series.map((s) => (
              <circle
                key={s.id}
                cx={hover}
                cy={y(valueAt(s, hoverT))}
                r="3.5"
                className={`series-dot ${s.className ?? ""}`}
              />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && hoverT !== null && (
        <div
          className="lt-chart-tip"
          style={{ left: Math.min(hover + 12, w - 170) }}
          aria-hidden
        >
          <strong>{utcDay(hoverT)}</strong>
          {series.map((s) => (
            <span key={s.id}>
              <i className={`swatch ${s.className ?? ""}`} />
              {s.label}
              <b className="lt-num">{format(valueAt(s, hoverT))}</b>
            </span>
          ))}
        </div>
      )}
      <details className="lt-chart-data">
        <summary>Chart data</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Series</th>
              <th scope="col">Time (UTC)</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {series.flatMap((s) =>
              s.points.map((p, i) => (
                <tr key={`${s.id}-${i}`}>
                  <td>{s.label}</td>
                  <td>{timestamp(p.at)}</td>
                  <td className="lt-num">{format(p.value)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/* --------------------------------------------------------------- waterfall */

/** Before costs → each cost → net, on one horizontal scale. */
export function Waterfall({
  start,
  costs,
  label,
}: {
  start: { label: string; value: number };
  costs: { label: string; value: number; hint?: string }[];
  label: string;
}) {
  const net = costs.reduce((n, c) => n - c.value, start.value);
  const rows: { label: string; from: number; to: number; kind: string; value: number }[] = [
    { label: start.label, from: 0, to: start.value, kind: "start", value: start.value },
  ];
  let level = start.value;
  for (const c of costs) {
    rows.push({ label: c.label, from: level, to: level - c.value, kind: "cost", value: -c.value });
    level -= c.value;
  }
  rows.push({ label: "Net result", from: 0, to: net, kind: net >= 0 ? "net" : "net loss", value: net });
  const lo = Math.min(0, ...rows.flatMap((r) => [r.from, r.to]));
  const hi = Math.max(0, ...rows.flatMap((r) => [r.from, r.to]));
  const span = hi - lo || 1;
  const at = (v: number) => ((v - lo) / span) * 100;
  return (
    <div className="lt-waterfall" role="img" aria-label={label}>
      {rows.map((r) => (
        <div className="row" key={r.label}>
          <span className="name">{r.label}</span>
          <span className="track">
            <span
              className={`bar ${r.kind}`}
              style={{
                left: `${at(Math.min(r.from, r.to))}%`,
                width: `${Math.max(at(Math.max(r.from, r.to)) - at(Math.min(r.from, r.to)), 0.8)}%`,
              }}
            />
          </span>
          <span className={`lt-num value ${r.value < 0 ? "lt-neg" : ""}`}>
            {r.value < 0 ? "−" : r.kind === "start" ? "" : "+"}
            {usd(Math.abs(r.value))}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ ladder */

/**
 * Where a position sits between its stop and its high: stop, entry, the
 * current price (or exit) and, when set, the price that arms the trailing stop.
 */
export function Ladder({
  stop,
  entry,
  mark,
  high,
  arm,
  closed = false,
  large = false,
}: {
  stop: number;
  entry: number;
  mark: number;
  high: number;
  arm?: number | null;
  closed?: boolean;
  large?: boolean;
}) {
  const lo = Math.min(stop, mark) * 0.995;
  const hi = Math.max(high, mark, entry, arm ?? 0) * 1.005;
  const at = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const up = mark >= entry;
  return (
    <div
      className={`lt-ladder ${large ? "large" : ""}`}
      role="img"
      aria-label={`Stop ${price(stop)}, entry ${price(entry)}, ${closed ? "exit" : "now"} ${price(mark)}, high ${price(high)}${arm ? `, trailing stop arms at ${price(arm)}` : ""}`}
    >
      <span className="rail" />
      <span
        className={`move ${up ? "up" : "down"}`}
        style={{
          left: `${at(Math.min(entry, mark))}%`,
          width: `${Math.abs(at(mark) - at(entry))}%`,
        }}
      />
      <span className="tick stop" style={{ left: `${at(stop)}%` }} data-label="Stop" />
      {arm ? (
        <span className="tick arm" style={{ left: `${at(arm)}%` }} data-label="Trail arms" />
      ) : null}
      <span className="tick entry" style={{ left: `${at(entry)}%` }} data-label="Entry" />
      <span className="tick high" style={{ left: `${at(high)}%` }} data-label="High" />
      <span
        className={`dot ${up ? "up" : "down"} ${closed ? "closed" : ""}`}
        style={{ left: `${at(mark)}%` }}
        data-label={closed ? "Exit" : "Now"}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ meters */

export function Meter({
  value,
  max,
  tone = "brand",
  label,
}: {
  value: number;
  max: number;
  tone?: "brand" | "positive" | "negative" | "warning";
  label: string;
}) {
  const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <span
      className={`lt-meter ${tone}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
    >
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}

/** Used and free slots as dots (up to 12). */
export function Slots({ used, total }: { used: number; total: number }) {
  const shown = Math.min(total, 12);
  return (
    <span className="lt-slots" aria-label={`${used} of ${total} slots in use`} role="img">
      {Array.from({ length: shown }, (_, i) => (
        <i key={i} className={i < used ? "on" : ""} />
      ))}
    </span>
  );
}

/** Share of the holding period used, as a ring. */
export function TimeRing({
  share,
  children,
}: {
  share: number;
  children?: ReactNode;
}) {
  const r = 9,
    c = 2 * Math.PI * r;
  const s = Math.min(Math.max(share, 0), 1);
  return (
    <span className="lt-ring">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r={r} className="track" />
        <circle
          cx="12"
          cy="12"
          r={r}
          className={`fill ${s > 0.8 ? "late" : ""}`}
          strokeDasharray={`${c * s} ${c}`}
          transform="rotate(-90 12 12)"
        />
      </svg>
      {children}
    </span>
  );
}
