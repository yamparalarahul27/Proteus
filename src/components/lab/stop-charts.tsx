"use client";

import { usd } from "@/lib/lab/mock-data";
import { CASE_LABELS, type CaseState } from "@/lib/lab/stops";
import { useWidth } from "./charts";

/* --------------------------------------------------------- outcome strip */

const STRIP_ORDER: CaseState[] = ["within", "over", "incomplete", "closing"];

/**
 * Every stop the book has hit as one bar, split by outcome, with a filled
 * tile per outcome underneath.
 */
export function OutcomeStrip({ counts }: { counts: Record<CaseState, number> }) {
  const total = STRIP_ORDER.reduce((n, k) => n + counts[k], 0);
  const parts = STRIP_ORDER.filter((k) => counts[k] > 0);
  return (
    <div className="lt-outcomes">
      <span
        className="lt-outcome-strip"
        role="img"
        aria-label={STRIP_ORDER.map((k) => `${counts[k]} ${CASE_LABELS[k].toLowerCase()}`).join(", ")}
      >
        {parts.map((k) => (
          <span key={k} className={k} style={{ flexGrow: counts[k], flexBasis: `${(counts[k] / total) * 100}%` }} />
        ))}
      </span>
      <ul className="lt-outcome-tiles">
        {STRIP_ORDER.map((k) => (
          <li key={k} className={`${k} ${counts[k] ? "" : "zero"}`}>
            <b className="lt-num">{counts[k]}</b>
            <span>{CASE_LABELS[k]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* --------------------------------------------------------------- loss bar */

/**
 * Loss against plan on one dollar scale: the bar is the paper loss, the tick
 * is the loss planned at entry, and red past the tick is the overrun.
 */
export function LossBar({
  planned,
  paper,
  state,
  max,
}: {
  planned: number | null;
  paper: number | null;
  state: CaseState;
  max: number;
}) {
  const pct = (v: number) => Math.min(100, Math.max(0, (v / (max || 1)) * 100));
  const over = state === "over" && planned !== null && paper !== null && paper > planned;
  const label =
    paper !== null && planned !== null
      ? `Paper loss ${usd(paper)} against a planned ${usd(planned)}`
      : planned !== null
        ? `Planned loss ${usd(planned)}, no recorded exit`
        : "No planned loss recorded";
  return (
    <span className={`lt-lossbar ${state}`} role="img" aria-label={label}>
      {paper !== null && <span className="fill" style={{ width: `${pct(over ? planned! : paper)}%` }} />}
      {over && (
        <span className="over" style={{ left: `${pct(planned!)}%`, width: `${pct(paper!) - pct(planned!)}%` }} />
      )}
      {planned !== null && <span className="plan" style={{ left: `${pct(planned)}%` }} />}
    </span>
  );
}

/* ------------------------------------------------------ stop price chart */

export type StopChartInput = {
  entry: number;
  stop: number;
  trigger: number | null;
  /** Net exit price (proceeds ÷ quantity); null while closing or ungraded. */
  exit: number | null;
  state: CaseState;
  retries: number;
  /** "$3.01 over" or "$0.20 under", drawn beside the gap at the exit. */
  gapLabel: string | null;
};

const fmt = (n: number) => `$${Number(n.toPrecision(4))}`;

/**
 * The stop's story on a price scale: entry and stop as reference lines, the
 * mark that tripped the stop, the quoted exit, and the gap between the
 * planned exit (on the stop line) and the recorded one.
 */
export function StopPriceChart(input: StopChartInput) {
  const [ref, width] = useWidth<HTMLDivElement>(480);
  const { entry, stop, trigger, exit, state, retries, gapLabel } = input;
  const narrow = width < 420;
  const height = 214;
  const gutter = 62;
  const top = 14;
  const bottom = height - 46;
  const x0 = gutter + 34;
  const x2 = width - (narrow ? 84 : 104);
  const x1 = (x0 + x2) / 2;

  const values = [entry, stop, trigger, exit].filter((v): v is number => v !== null);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || hi * 0.1) * 0.18;
  const y = (v: number) => bottom - ((v - (lo - pad)) / (hi + pad - (lo - pad))) * (bottom - top);

  const tone = state === "within" ? "pos" : state === "over" ? "neg" : "warn";
  const path = [
    `M${x0},${y(entry)}`,
    trigger !== null ? `L${x1},${y(trigger)}` : "",
    exit !== null && trigger !== null ? `L${x2},${y(exit)}` : "",
  ].join(" ");
  const retryMarks = Array.from({ length: Math.min(retries, 8) }, (_, i) => x1 + ((x2 - x1) * (i + 1)) / (Math.min(retries, 8) + 1));
  const exitName = exit !== null ? "Exit" : state === "closing" ? "Waiting" : "Not graded";

  return (
    <div className="lt-chart lt-stop-chart" ref={ref}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Entry ${fmt(entry)}, stop ${fmt(stop)}${trigger !== null ? `, stop triggered at a mark of ${fmt(trigger)}` : ""}${retries ? `, ${retries} quote ${retries === 1 ? "retry" : "retries"}` : ""}${exit !== null ? `, paper exit at ${fmt(exit)} net` : ", no recorded exit"}${gapLabel ? `, ${gapLabel} the plan` : ""}`}
      >
        {/* reference lines */}
        <line className="ref entry" x1={gutter} x2={width - 8} y1={y(entry)} y2={y(entry)} />
        <line className="ref stop" x1={gutter} x2={width - 8} y1={y(stop)} y2={y(stop)} />
        <text className="axis" x={gutter - 8} y={y(entry) - 5} textAnchor="end">Entry</text>
        <text className="axis num" x={gutter - 8} y={y(entry) + 12} textAnchor="end">{fmt(entry)}</text>
        <text className="axis stop" x={gutter - 8} y={y(stop) - 5} textAnchor="end">Stop</text>
        <text className="axis stop num" x={gutter - 8} y={y(stop) + 12} textAnchor="end">{fmt(stop)}</text>

        {/* price path */}
        <path className={`path ${tone}`} d={path} pathLength={1} />
        {exit === null && trigger !== null && state === "closing" && (
          <line className="path pending" x1={x1} y1={y(trigger)} x2={x2} y2={y(stop)} />
        )}

        {/* planned exit and the gap to the recorded one */}
        <circle className="planned" cx={x2} cy={y(stop)} r={5} />
        {exit !== null && (
          <>
            <line className={`gap ${tone}`} x1={x2} x2={x2} y1={y(stop)} y2={y(exit)} />
            <line className={`gap ${tone}`} x1={x2 - 5} x2={x2 + 5} y1={y(exit)} y2={y(exit)} />
            {gapLabel && (
              <text className={`gap-label ${tone}`} x={x2 + 12} y={(y(stop) + y(exit)) / 2 + 4}>
                {gapLabel}
              </text>
            )}
          </>
        )}

        {/* events */}
        <circle className="dot entry" cx={x0} cy={y(entry)} r={5} />
        {trigger !== null && <circle className="dot trigger" cx={x1} cy={y(trigger)} r={5.5} />}
        {exit !== null && <circle className={`dot ${tone}`} cx={x2} cy={y(exit)} r={5.5} />}
        {retryMarks.map((x, i) => (
          <rect key={i} className="retry" x={x - 4} y={bottom + 2} width={8} height={8} transform={`rotate(45 ${x} ${bottom + 6})`} />
        ))}

        {/* x labels */}
        <line className="base" x1={gutter} x2={width - 8} y1={bottom + 6} y2={bottom + 6} />
        {[
          { x: x0, name: "Entry", value: fmt(entry) },
          { x: x1, name: narrow ? "Stop hit" : "Stop triggered", value: trigger !== null ? fmt(trigger) : "n/a" },
          { x: x2, name: exitName, value: exit !== null ? fmt(exit) : "n/a" },
        ].map((l) => (
          <g key={l.name}>
            <text className="label" x={l.x} y={bottom + 23} textAnchor="middle">{l.name}</text>
            <text className="label num" x={l.x} y={bottom + 40} textAnchor="middle">{l.value}</text>
          </g>
        ))}
      </svg>
      <ul className="lt-stop-chart-key">
        <li><i className="entry" />Entry</li>
        <li><i className="stop" />Fixed stop</li>
        <li><i className="trigger" />CoinGecko mark</li>
        {retries > 0 && <li><i className="retry" />Quote retry</li>}
        <li><i className="planned" />Planned exit</li>
      </ul>
    </div>
  );
}
