"use client";

import { useMemo, useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { SwapIcon } from "@phosphor-icons/react/dist/csr/Swap";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ClockCountdownIcon } from "@phosphor-icons/react/dist/csr/ClockCountdown";
import { GraduationCapIcon } from "@phosphor-icons/react/dist/csr/GraduationCap";
import { practiceQuote, practiceSignal, walletWouldShow } from "@/lib/lab/practice";
import { quoteReceive } from "@/lib/lab/quote";
import { QuoteFacts } from "./QuoteFacts";
import { EmptyState, Panel, Tag, TokenName, useNow } from "./ui";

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
            token’s own units, the impact and the deadline. Then approve or skip it. Nothing is sent.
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
];

function PracticeReview({ startedAt, onRestart, onClose }: { startedAt: number; onRestart: () => void; onClose: () => void }) {
  const now = useNow();
  const [stage, setStage] = useState<Stage>("signal");
  const signal = useMemo(() => practiceSignal(startedAt), [startedAt]);
  const prepared = stage === "signal" ? undefined : practiceQuote(signal);
  const receive = prepared ? quoteReceive(signal, prepared) : null;
  const expiresAt = Date.parse(signal.expires_at);
  const expired = now > 0 && expiresAt <= now;
  const decided = stage === "approved" || stage === "skipped";
  const current = decided ? 2 : stage === "quote" ? 1 : 0;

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
        {STEPS.map((s, i) => (
          <li key={s.stage} className={decided || i < current ? "done" : i === current ? "current" : ""} aria-current={!decided && i === current ? "step" : undefined}>
            <i aria-hidden>{decided || i < current ? <CheckIcon size={12} weight="bold" /> : i + 1}</i>
            {s.label}
          </li>
        ))}
      </ol>

      <div className="lt-detail-hero">
        <TokenName symbol={signal.token.symbol} sub={signal.reason} size={40} />
        <Tag tone="positive">Buy</Tag>
      </div>

      {stage === "approved" ? (
        <EmptyState icon={PenNibIcon} tone="positive" title="Here your wallet would open" action={restart}>
          In live mode, Sign and send opens your wallet with this exact swap. Nothing moves until you
          approve it there, and the Lab can’t sign for you. In this practice nothing was sent.
        </EmptyState>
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
