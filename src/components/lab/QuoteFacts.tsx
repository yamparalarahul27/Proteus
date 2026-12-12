"use client";

import { usd } from "@/lib/lab/mock-data";
import type { QuoteReceive } from "@/lib/lab/quote";
import type { PreparedSignal, Signal } from "@/lib/lab/wallet";
import { useLab } from "./context";
import { InfoTip, duration } from "./ui";

/**
 * The four facts a signal review shows: what you spend, what you receive in
 * the output asset's own units, price impact against the buy cap, and the
 * signal's deadline. Shared by the live review and the practice signal so
 * both read the same.
 */
export function QuoteFacts({
  signal,
  prepared,
  receive,
  now,
  expiresAt,
}: {
  signal: Signal;
  prepared: PreparedSignal | undefined;
  receive: QuoteReceive | null;
  now: number;
  expiresAt: number;
}) {
  const { regime } = useLab();
  const isBuy = signal.side === "buy";
  const expired = now > 0 && expiresAt <= now;
  const impact = prepared ? Number(prepared.quote.price_impact_pct) : null;
  const adverse = impact === null ? null : Math.max(0, -impact);

  return (
    <dl className="lt-quote">
      <div>
        <dt>{isBuy ? "You spend" : "Position value"}</dt>
        <dd className="lt-num">
          {prepared ? usd(Number(prepared.quote.in_usd)) : signal.notional_usd ? `≈ ${usd(Number(signal.notional_usd))}` : "n/a"}
        </dd>
      </div>
      <div>
        <dt>You receive</dt>
        <dd className={`lt-num lt-receive ${receive && !receive.ok ? "lt-neg" : ""}`}>
          {!receive ? (
            "n/a"
          ) : receive.ok ? (
            <>
              {receive.amount} <small>{receive.symbol}</small>
            </>
          ) : (
            "Can’t show safely"
          )}
        </dd>
      </div>
      <div>
        <dt>
          Price impact
          <InfoTip>
            {isBuy
              ? "How much this swap moves the price against you. A buy above the cap is blocked."
              : "How much this swap moves the price against you. Exits are never blocked by impact, so a position can always close; a large impact means you receive less."}
          </InfoTip>
        </dt>
        <dd className={`lt-num ${isBuy && adverse !== null && regime.impactCapPct !== null && adverse > regime.impactCapPct ? "lt-neg" : ""}`}>
          {adverse === null ? "n/a" : `${adverse.toFixed(2)}%`}
          {isBuy && regime.impactCapPct !== null && <small> buy cap {regime.impactCapPct.toFixed(2)}%</small>}
        </dd>
      </div>
      <div>
        <dt>
          Signal expires in
          <InfoTip>After this the signal can’t be signed. A quote can go stale sooner; get a new quote if the price has moved.</InfoTip>
        </dt>
        <dd className="lt-num">{now ? (expired ? "Expired" : duration(expiresAt - now)) : "n/a"}</dd>
      </div>
    </dl>
  );
}
