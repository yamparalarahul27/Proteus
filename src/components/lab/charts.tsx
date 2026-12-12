"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { price, timestamp, usd } from "@/lib/lab/mock-data";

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

export function Sparkline({
  points,
  width = 120,
  height = 34,
  label,
}: {
  points: Point[];
  width?: number;
  height?: number;
  label: string;
}) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values),
    max = Math.max(...values);
  const t0 = Date.parse(points[0].at),
    t1 = Math.max(Date.parse(points[points.length - 1].at), t0 + 1);
  const x = (at: string) => ((Date.parse(at) - t0) / (t1 - t0)) * (width - 4) + 2;
  const y = (v: number) =>
    max === min ? height / 2 : 3 + ((max - v) / (max - min)) * (height - 6);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.at)},${y(p.value)}`).join("");
  const up = values[values.length - 1] >= values[0];
  const last = points[points.length - 1];
  return (
    <svg
      className={`lt-spark ${up ? "up" : "down"}`}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <path d={`${d}L${x(last.at)},${height}L2,${height}Z`} className="area" />
      <path d={d} className="line" />
      <circle cx={x(last.at)} cy={y(last.value)} r="2.5" className="dot" />
    </svg>
  );
}

/** A sparkline as wide as its column, for rows with room to spare. */
export function FluidSparkline({
  points,
  height = 38,
  label,
}: {
  points: Point[];
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(120);
  return (
    <div ref={ref} className="lt-spark-fluid">
      <Sparkline points={points} width={width} height={height} label={label} />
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

/* ------------------------------------------------------------ line chart */

export type Series = {
  id: string;
  label: string;
  points: Point[];
  className?: string;
  dashed?: boolean;
};

const utcDay = (t: number) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(t);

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
