"use client";

import type { CSSProperties } from "react";
import type { Signal } from "@lab-contract/api";
import { SCREEN_CHECKS } from "@/lib/lab/plan";
import { TimeRing } from "./charts";
import { ArrowDownRightIcon, ArrowUpRightIcon } from "./icons";
import { CHECK_ICONS } from "./check-icons";
import { FloatLayer, Num, duration, useFloat } from "./ui";

/**
 * The six safety checks a buy passed. A strategy only buys tokens that passed
 * the screen, so every check shows as passed. Each check takes focus, and
 * hovering or focusing one says what it checks.
 */
export function PassedChecks() {
  return (
    <ul className="lt-passed" aria-label="Passed the six safety checks">
      {SCREEN_CHECKS.map((c) => {
        const CheckIcon = CHECK_ICONS[c.key];
        return (
          <li key={c.key} tabIndex={0} aria-label={`${c.label}: passed. ${c.rule}`}>
            <CheckIcon size={15} aria-hidden />
            <span>{c.label}</span>
            <span className="lt-passed-tip" aria-hidden>
              <strong>{c.label}</strong>
              {c.rule}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The six checks a buy passed, each in its own circle, stacked in a tile on
 * its desk row: a button that opens the signal's review, where each check
 * shows its value against its limit. Hovering or focusing it says why the
 * strategy bought, and which checks passed, in a tip drawn on the page itself
 * and placed against the window, so the row's transform and the panel's
 * clipping can't move or cut it.
 */
export function ChecksSquare({ reason, open, onOpen }: { reason: string; open?: boolean; onOpen: () => void }) {
  const float = useFloat();
  return (
    <button
      type="button"
      className="lt-checks-square"
      onClick={onOpen}
      aria-expanded={open}
      aria-label={`${reason}. Open the review to see each check.`}
      onMouseEnter={(e) => float.show(e.currentTarget)}
      onMouseLeave={float.hide}
      onFocus={(e) => float.show(e.currentTarget)}
      onBlur={float.hide}
    >
      {SCREEN_CHECKS.map((c, i) => {
        const CheckIcon = CHECK_ICONS[c.key];
        return (
          <i key={c.key} style={{ "--i": i } as CSSProperties}>
            <CheckIcon size={11} aria-hidden />
          </i>
        );
      })}
      {float.at && (
        <FloatLayer>
          <span className="lt-checks-tip" aria-hidden style={float.at}>
            <strong>{reason}</strong>
            {SCREEN_CHECKS.map((c) => c.label).join(" · ")}
          </span>
        </FloatLayer>
      )}
    </button>
  );
}

/** Which way a signal trades: buy opens a position, sell closes one. */
export function SideBadge({ side }: { side: Signal["side"] }) {
  return (
    <span className={`lt-side ${side}`}>
      <span className="lt-side-icon" aria-hidden>
        {side === "buy" ? <ArrowUpRightIcon size={17} weight="bold" /> : <ArrowDownRightIcon size={17} weight="bold" />}
      </span>
      <span className="lt-side-text">
        <strong>{side === "buy" ? "Buy" : "Sell"}</strong>
        <small>{side === "buy" ? "Entry" : "Exit"}</small>
      </span>
    </span>
  );
}

/**
 * How long a signal stays open: a ring that fills as its window runs out,
 * turning amber near the end, with the time left beside it.
 */
export function SignalTimer({
  signal,
  now,
  note = "to review",
}: {
  signal: Signal;
  now: number;
  note?: string | null;
}) {
  const start = Date.parse(signal.created_at),
    end = Date.parse(signal.expires_at);
  const share = now ? (now - start) / Math.max(1, end - start) : 0;
  return (
    <span className={`lt-countdown${share > 0.8 ? " late" : ""}`}>
      <TimeRing share={share}>
        <span className="lt-countdown-text">
          <Num>{now ? duration(end - now) : "n/a"}</Num>
          {note && <small>{note}</small>}
        </span>
      </TimeRing>
    </span>
  );
}
