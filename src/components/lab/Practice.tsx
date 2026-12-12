"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { Exits } from "@/lib/lab/exits";
import { PRACTICE_EXITS, practiceEntry, practiceQuote, practiceSignal, walletWouldShow } from "@/lib/lab/practice";
import { quoteReceive } from "@/lib/lab/quote";
import { QuoteFacts } from "./QuoteFacts";
import { StopLadder } from "./StopLadder";
import { EmptyState, IconSwap, Panel, Tag, TokenName, useNow } from "./ui";
import { ArrowCounterClockwiseIcon, CheckCircleIcon, CheckIcon, ClockCountdownIcon, GraduationCapIcon, PenNibIcon, SwapIcon } from "./icons";

/**
 * A practice signal for anyone without a wallet: the same review a live
 * signal gets, on a fictional token, built entirely in the browser. It makes
 * no wallet, prepare, submit or skip call.
 */
export function Practice() {
  const [startedAt, setStartedAt] = useState<number | null>(null);

  if (startedAt === null)
    return (
      <Panel className="lt-practice-intro">
        <span className="lt-practice-icon" aria-hidden>
          <GraduationCapIcon size={22} weight="duotone" />
        </span>
        <div>
          <strong>Try a decision without a wallet</strong>
          <span>
            Review a practice signal the way you would a real one: the quote, the amount in the
            token’s own units, the impact and the deadline. Approve it, then drag its stop loss and
            trailing stop to see what each would mean in dollars. Nothing is sent.
          </span>
        </div>
        <button type="button" className="lt-button" onClick={() => setStartedAt(Date.now())}>
          Open a practice signal
        </button>
      </Panel>
    );

  return (
    <Panel className="lt-practice">
      <PracticeReview key={startedAt} startedAt={startedAt} onRestart={() => setStartedAt(Date.now())} onClose={() => setStartedAt(null)} />
    </Panel>
  );
}

type Stage = "signal" | "quote" | "approved" | "skipped";
const STEPS: { stage: Stage; label: string }[] = [
  { stage: "signal", label: "Signal" },
  { stage: "quote", label: "Quote" },
  { stage: "approved", label: "Decide" },
  { stage: "approved", label: "Exits" },
];

function PracticeReview({ startedAt, onRestart, onClose }: { startedAt: number; onRestart: () => void; onClose: () => void }) {
  const now = useNow();
  const [stage, setStage] = useState<Stage>("signal");
  const signal = useMemo(() => practiceSignal(startedAt), [startedAt]);
  const prepared = stage === "signal" ? undefined : practiceQuote(signal);
  const receive = prepared ? quoteReceive(signal, prepared) : null;
  const expiresAt = Date.parse(signal.expires_at);
  const expired = now > 0 && expiresAt <= now;
  // Approved moves on to setting exits; skipped ends at the decision.
  const steps = stage === "skipped" ? STEPS.slice(0, 3) : STEPS;
  const current = stage === "approved" ? 3 : stage === "skipped" ? 2 : stage === "quote" ? 1 : 0;
  const done = (i: number) => i < current || stage === "skipped";

  const restart = (
    <button type="button" className="lt-button" onClick={onRestart}>
      <ArrowCounterClockwiseIcon size={16} aria-hidden /> Start over
    </button>
  );

  return (
    <div className="lt-review">
      <div className="lt-practice-head">
        <Tag tone="warning">Practice</Tag>
        <span className="lt-practice-note">Fictional token and quote. Nothing touches a wallet or the Lab backend.</span>
        <button type="button" className="lt-button ghost small" onClick={onClose}>
          Close
        </button>
      </div>

      <ol className="lt-follow-steps" aria-label="Practice steps">
        {steps.map((s, i) => (
          <li key={s.label} className={done(i) ? "done" : i === current ? "current" : ""} aria-current={!done(i) && i === current ? "step" : undefined}>
            <i aria-hidden>
              <IconSwap show={done(i) ? "done" : "step"} icons={{ step: i + 1, done: <CheckIcon size={12} weight="bold" /> }} />
            </i>
            {s.label}
          </li>
        ))}
      </ol>

      <div className="lt-detail-hero">
        <TokenName symbol={signal.token.symbol} sub={signal.reason} size={40} />
        <Tag tone="positive">Buy</Tag>
      </div>

      {stage === "approved" && prepared ? (
        <PracticeExits symbol={signal.token.symbol} entry={practiceEntry(prepared)} cost={Number(prepared.quote.in_usd)} restart={restart} />
      ) : stage === "skipped" ? (
        <EmptyState icon={CheckCircleIcon} title="Skipped" action={restart}>
          In live mode this records the signal as skipped in your history. Nothing is signed, and the
          strategy keeps running.
        </EmptyState>
      ) : (
        <>
          <QuoteFacts signal={signal} prepared={prepared} receive={receive} now={now} expiresAt={expiresAt} />

          {prepared && receive?.ok && (
            <div className="lt-practice-wallet">
              <strong>In live mode your wallet asks you to approve</strong>
              <ul>
                {walletWouldShow(prepared, receive).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {expired ? (
            <EmptyState icon={ClockCountdownIcon} tone="warning" title="This practice signal expired" action={restart}>
              A real signal can’t be signed after its deadline either. Start over to try again.
            </EmptyState>
          ) : (
            <div className="lt-review-actions">
              {stage === "signal" ? (
                <button type="button" className="lt-button primary large" onClick={() => setStage("quote")}>
                  <SwapIcon size={18} aria-hidden /> Get example quote
                </button>
              ) : (
                <button type="button" className="lt-button primary large" onClick={() => setStage("approved")} disabled={!receive?.ok}>
                  <PenNibIcon size={18} aria-hidden /> Approve example
                </button>
              )}
              <button type="button" className="lt-button" onClick={() => setStage("skipped")}>
                Skip example
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** After approving: the practice position, with exits to drag. */
function PracticeExits({ symbol, entry, cost, restart }: { symbol: string; entry: number; cost: number; restart: ReactNode }) {
  const [exits, setExits] = useState<Exits>({ stop: PRACTICE_EXITS.stop, arm: PRACTICE_EXITS.arm });
  return (
    <div className="lt-practice-exits">
      <p className="lt-callout positive">
        <PenNibIcon size={17} aria-hidden />
        <span>
          In live mode your wallet would open here with this exact swap. Nothing was sent. Now set
          where this practice position sells: drag the red and green lines, or use the arrow keys.
        </span>
      </p>
      <StopLadder
        symbol={symbol}
        entry={entry}
        cost={cost}
        now={entry}
        exits={exits}
        trailPct={PRACTICE_EXITS.trailPct}
        holdDays={PRACTICE_EXITS.holdDays}
        onChange={setExits}
      />
      <div className="lt-review-actions">{restart}</div>
    </div>
  );
}
