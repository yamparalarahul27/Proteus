"use client";

import { tokenImage } from "@/lib/lab/api";
import { usd } from "@/lib/lab/mock-data";
import { impactBar, type QuoteReceive } from "@/lib/lab/quote";
import type { PreparedSignal, Signal } from "@/lib/lab/wallet";
import { useLab } from "./context";
import { TimeRing } from "./charts";
import { ArrowRightIcon } from "./icons";
import { InfoTip, TokenMark, duration } from "./ui";

/**
 * A signal review's quote, as a swap: what you spend, an arrow, what you
 * receive in the output asset's own units, with the token's coin on the side
 * it moves. Under it, price impact as a bar against the buy cap, and the time
 * left as a ring. Shared by the live review and the practice signal so both
 * read the same.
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
  const cap = regime.impactCapPct;
  const bar = impactBar(adverse, isBuy ? regime.impactCapPct : null);
  const over = isBuy && adverse !== null && cap !== null && adverse > cap;
  const created = Date.parse(signal.created_at);
  const share = now && expiresAt > created ? (now - created) / (expiresAt - created) : 0;
  const coin = <TokenMark symbol={signal.token.symbol} image={tokenImage(signal.token.image_url)} size={22} />;
  const dollars = (
    <span className="lt-quote-usd" aria-hidden>
      $
    </span>
  );

  return (
    <div className={`lt-quote ${isBuy ? "buy" : "sell"}`}>
      <div className="lt-quote-swap">
        <dl>
          <dt>
            {isBuy ? dollars : coin}
            {isBuy ? "You spend" : "Position value"}
          </dt>
          <dd className="lt-num">
            {prepared ? usd(Number(prepared.quote.in_usd)) : signal.notional_usd ? `≈ ${usd(Number(signal.notional_usd))}` : "n/a"}
          </dd>
        </dl>
        <span className="lt-quote-arrow" aria-hidden>
          <ArrowRightIcon size={16} />
        </span>
        <dl>
          <dt>
            {isBuy ? coin : dollars}
            You receive
          </dt>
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
        </dl>
      </div>
      <div className="lt-quote-gauges">
        <dl>
          <dt>
            Price impact
            <InfoTip>
              {isBuy
                ? "How much this swap moves the price against you. A buy above the cap is blocked."
                : "How much this swap moves the price against you. Exits are never blocked by impact, so a position can always close; a large impact means you receive less."}
            </InfoTip>
          </dt>
          <dd>
            <span className={`lt-quote-bar${over ? " over" : ""}`} aria-hidden>
              <i className="fill" style={{ width: `${bar.at * 100}%` }} />
              {bar.cap !== null && <i className="cap" style={{ left: `${bar.cap * 100}%` }} />}
            </span>
            <span className={`lt-num ${over ? "lt-neg" : ""}`}>{adverse === null ? "n/a" : `${adverse.toFixed(2)}%`}</span>
            {isBuy && cap !== null && <small>buy cap {cap.toFixed(2)}%</small>}
          </dd>
        </dl>
        <dl>
          <dt>
            Signal expires in
            <InfoTip>After this the signal can’t be signed. A quote can go stale sooner; get a new quote if the price has moved.</InfoTip>
          </dt>
          <dd>
            <TimeRing share={share}>
              <span className="lt-num">{now ? (expired ? "Expired" : duration(expiresAt - now)) : "n/a"}</span>
            </TimeRing>
          </dd>
        </dl>
      </div>
    </div>
  );
}
