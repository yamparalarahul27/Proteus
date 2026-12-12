"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  atMove,
  exitBounds,
  ladderWindow,
  moveExit,
  moveOf,
  movePct,
  trailFloor,
  type ExitLine,
  type Exits,
  type LadderWindow,
} from "@/lib/lab/exits";
import { price, signedUsd } from "@/lib/lab/mock-data";
import { GripIcon } from "./icons";
import { RichText } from "./ui";

type Row = {
  kind: "stop" | "arm" | "trail" | "entry" | "now" | "high";
  pct: number;
  label: string;
  line?: ExitLine;
};

const KEY_STEP: Record<string, number> = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 5, PageDown: -5 };
/** Lines closer than this share of the height would overlap their tags. */
const CROWDED = 9;

/**
 * A position's exits as price lines: the stop loss under the entry, the line
 * where the trailing stop starts above it, each with its move and its dollars
 * in pills. With `onChange` the stop and trail lines drag (or take arrow
 * keys); without it the ladder only shows them.
 */
export function StopLadder({
  symbol,
  entry,
  cost,
  now,
  high = null,
  exits,
  trailPct,
  trailStop = null,
  holdDays = null,
  onChange,
}: {
  symbol: string;
  entry: number;
  cost: number;
  now: number;
  high?: number | null;
  exits: Exits;
  trailPct: number | null;
  /** An armed trailing stop's price. The trail line is then fixed, and the arm line gone. */
  trailStop?: number | null;
  holdDays?: number | null;
  onChange?: (exits: Exits) => void;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ line: ExitLine; win: LadderWindow } | null>(null);

  const nowPct = moveOf(entry, now);
  const highPct = high === null ? null : moveOf(entry, high);
  const trailPctNow = trailStop === null ? null : moveOf(entry, trailStop);
  const arm = trailPctNow === null && trailPct !== null ? exits.arm : null;
  const levels = [exits.stop, 0, nowPct, arm, highPct, trailPctNow].filter((n): n is number => n !== null);
  const win = drag?.win ?? ladderWindow(levels);
  const y = (pct: number) => ((win.hi - pct) / (win.hi - win.lo)) * 100;

  // The lines people set come first; fixed marks join only where they fit.
  const rows: Row[] = [{ kind: "stop", pct: exits.stop, label: "Stop loss", line: "stop" }];
  if (arm !== null) rows.push({ kind: "arm", pct: arm, label: "Trail starts", line: "arm" });
  if (trailPctNow !== null) rows.push({ kind: "trail", pct: trailPctNow, label: "Trailing stop" });
  const fits = (pct: number) => rows.every((r) => Math.abs(y(r.pct) - y(pct)) >= CROWDED);
  const nowOnEntry = Math.abs(y(nowPct) - y(0)) < CROWDED;
  if (fits(0)) rows.push({ kind: "entry", pct: 0, label: nowOnEntry ? "Entry · now" : "Entry" });
  if (!nowOnEntry && fits(nowPct)) rows.push({ kind: "now", pct: nowPct, label: "Now" });
  if (highPct !== null && highPct - nowPct > 0.05 && fits(highPct)) rows.push({ kind: "high", pct: highPct, label: "High" });

  const at = (pct: number) => atMove(entry, cost, pct);
  const valueText = (r: Row) =>
    `${r.label} at ${price(at(r.pct).price)}, ${movePct(r.pct)} from entry, about ${signedUsd(at(r.pct).usd)}`;

  function handlers(line: ExitLine) {
    const set = (to: number) => onChange?.(moveExit(exits, line, to, nowPct));
    return {
      onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (!onChange || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus();
        setDrag({ line, win });
      },
      onPointerMove(e: PointerEvent<HTMLDivElement>) {
        if (drag?.line !== line || !chart.current) return;
        const box = chart.current.getBoundingClientRect();
        const span = drag.win.hi - drag.win.lo;
        // Held inside the chart; let go and it widens to give more room.
        const to = drag.win.hi - ((e.clientY - box.top) / box.height) * span;
        set(Math.min(drag.win.hi - span * 0.04, Math.max(drag.win.lo + span * 0.04, to)));
      },
      onPointerUp: () => setDrag(null),
      onPointerCancel: () => setDrag(null),
      onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        const bounds = exitBounds(exits, nowPct)[line];
        const current = line === "stop" ? exits.stop : (exits.arm ?? 0);
        const to = e.key === "Home" ? bounds.min : e.key === "End" ? bounds.max : e.key in KEY_STEP ? current + KEY_STEP[e.key] : null;
        if (to === null) return;
        e.preventDefault();
        set(to);
      },
    };
  }

  const stopAt = at(exits.stop);
  const floor = arm !== null && trailPct !== null ? trailFloor(arm, trailPct) : null;
  const sentences = [
    exits.stop < 0
      ? `If ${symbol} falls to ${price(stopAt.price)}, it sells for about ${signedUsd(stopAt.usd)}.`
      : `If ${symbol} drops back to ${price(stopAt.price)}, it sells and keeps about ${signedUsd(stopAt.usd)}.`,
    arm !== null && trailPct !== null
      ? `At ${price(at(arm).price)} the stop starts following ${trailPct}% under the high${
          floor !== null && floor > 0 ? `, so the trade keeps at least ${movePct(floor)}` : ""
        }.`
      : trailStop !== null
        ? `The trailing stop is on: it sits at ${price(trailStop)} and rises with the high.`
        : null,
    holdDays ? `Whatever happens, it sells after ${holdDays} ${holdDays === 1 ? "day" : "days"}.` : null,
  ].filter((s): s is string => s !== null);

  return (
    <div className={`lt-exits${onChange ? " editable" : ""}${drag ? " dragging" : ""}`}>
      <div className="lt-exits-chart" ref={chart}>
        <span
          className={`lt-exit-zone ${exits.stop < 0 ? "loss" : "kept"}`}
          style={{ top: `${y(Math.max(0, exits.stop))}%`, height: `${Math.abs(y(exits.stop) - y(0))}%` }}
          aria-hidden
        />
        {arm !== null && (
          <span className="lt-exit-zone gain" style={{ top: `${y(arm)}%`, height: `${y(0) - y(arm)}%` }} aria-hidden />
        )}
        {rows.map((r) => {
          const usdAt = at(r.pct).usd;
          const slider = r.line && onChange;
          const bounds = r.line ? exitBounds(exits, nowPct)[r.line] : null;
          return (
            <div
              key={r.kind}
              className={`lt-exit ${r.kind}${slider ? " drag" : ""}`}
              style={{ top: `${y(r.pct)}%` }}
              {...(slider && bounds
                ? {
                    role: "slider",
                    tabIndex: 0,
                    "aria-label": r.label,
                    "aria-orientation": "vertical" as const,
                    "aria-valuemin": bounds.min,
                    "aria-valuemax": bounds.max,
                    "aria-valuenow": Number(r.pct.toFixed(1)),
                    "aria-valuetext": valueText(r),
                    ...handlers(r.line!),
                  }
                : { "aria-hidden": true })}
            >
              <span className="lt-exit-tag">
                {slider && <GripIcon size={13} aria-hidden />}
                {r.label}
              </span>
              <span className="lt-exit-rule" />
              <span className="lt-exit-pills">
                <span className="lt-exit-pill lt-num">{movePct(r.pct)}</span>
                {Math.abs(usdAt) >= 0.005 && <span className="lt-exit-pill lt-num">{signedUsd(usdAt)}</span>}
              </span>
            </div>
          );
        })}
      </div>
      <dl className="lt-ladder-key">
        <div><dt><i className="stop" />Stop loss</dt><dd className="lt-num">{price(stopAt.price)}</dd></div>
        <div><dt><i className="entry" />Entry</dt><dd className="lt-num">{price(entry)}</dd></div>
        {Math.abs(nowPct) > 0.05 && <div><dt><i className="now" />Now</dt><dd className="lt-num">{price(now)}</dd></div>}
        {arm !== null && <div><dt><i className="arm" />Trail starts</dt><dd className="lt-num">{price(at(arm).price)}</dd></div>}
        {trailStop !== null && <div><dt><i className="arm" />Trailing stop</dt><dd className="lt-num">{price(trailStop)}</dd></div>}
      </dl>
      <p className="lt-exits-sum">
        {sentences.map((s) => (
          <span key={s}>
            <RichText text={s} />{" "}
          </span>
        ))}
      </p>
    </div>
  );
}
