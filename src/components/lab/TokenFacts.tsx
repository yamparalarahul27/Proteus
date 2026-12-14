"use client";

import type { CSSProperties } from "react";
import type { TokenDetail as ApiTokenDetail } from "@lab-contract/api";
import { CoinGeckoMark } from "@/components/CoinGeckoMark";
import { tokens as sampleTokens, price, sampleCloses, type ScreenToken } from "@/lib/lab/mock-data";
import { SCREEN_CHECKS, checkLine, checkReach, checkResultsWith, moveOver, type CheckExtra } from "@/lib/lab/plan";
import { isSampleMint, useTokenDetail } from "@/lib/lab/token-detail";
import { PriceChart } from "./charts";
import { useLab } from "./context";
import { ArrowUpRightIcon, CheckIcon, CircleNotchIcon, QuestionIcon, XIcon } from "./icons";
import { CHECK_ICONS } from "./check-icons";
import { Change, Num, TradeArrow } from "./ui";

const ACRONYMS = new Set(["amm", "clmm", "cpmm", "dlmm", "v2", "v3", "v4"]);
/** A DEX id as a name: "raydium-clmm" → "Raydium CLMM". */
const dexName = (id: string) =>
  id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");

type Closes = { at: string; value: number }[];

/** A pool's last 30 daily closes, oldest first. */
const closesOf = (detail: ApiTokenDetail | null): Closes =>
  (detail?.candles_day ?? []).slice(-30).map((c) => ({ at: c.ts, value: Number(c.close) }));

/**
 * A token's price and last 30 daily closes: a sample token's sample ones; for
 * a live token, the latest screen's price (or its main pool's) and the pool's
 * candles, undefined until the detail loads.
 */
export function useTokenMarket(mint: string): { price: number | null; closes: Closes | undefined } {
  const { tokens } = useLab();
  const detail = useTokenDetail(mint);
  if (isSampleMint(mint)) {
    const sample = sampleTokens.find((t) => t.mint === mint);
    return { price: sample?.price ?? null, closes: sample ? sampleCloses(sample) : [] };
  }
  const listed = tokens.find((t) => t.mint === mint)?.price;
  const pool = detail?.pools[0] ? Number(detail.pools[0].price_usd) : null;
  return {
    price: listed !== undefined && Number.isFinite(listed) ? listed : pool,
    closes: detail === undefined ? undefined : closesOf(detail),
  };
}

/**
 * A signal row's market cell, where the desk is wide. Like the row's other
 * cells, the figure on top and a small line under it: the token's price, then
 * its move over the last 30 days in its colour, led by the filled arrow badge
 * onboarding draws for buy (up) and sell (down). A sample
 * token's are sample, and say so on hover.
 */
export function SignalMarket({ mint }: { mint: string }) {
  const { price: now, closes } = useTokenMarket(mint);
  const move = closes ? moveOver(closes) : null;
  return (
    <span className="lt-num-cell lt-signal-market" title={isSampleMint(mint) ? "Sample prices, not market data" : undefined}>
      <Num>{now !== null ? price(now) : "n/a"}</Num>
      {move !== null && closes ? (
        <small className={`lt-signal-move ${move < 0 ? "down" : "up"}`}>
          <TradeArrow side={move < 0 ? "sell" : "buy"} />
          <Change value={move} percent /> in {closes.length} days
        </small>
      ) : (
        <small>price</small>
      )}
    </span>
  );
}

/**
 * What a token's detail adds to its checks: when its main pool opened, and the
 * latest authority reads. The main pool is the first: the backend lists pools
 * largest first, and picks the main pool the same way.
 */
export function tokenExtra(detail: ApiTokenDetail | null | undefined): CheckExtra {
  if (!detail) return {};
  return {
    poolCreatedAt: detail.pools[0]?.created_at ?? null,
    mintRevoked: detail.mint_authority_revoked,
    freezeRevoked: detail.freeze_authority_revoked,
  };
}

/**
 * The six checks, each as its value against the screen's limit, and the
 * result. A check with a figure has a bar: filled to where the value sits, a
 * tick at the limit.
 */
export function CheckFacts({ token, extra }: { token: ScreenToken; extra: CheckExtra }) {
  const results = checkResultsWith(token, extra);
  return (
    <ul className="lt-check-list">
      {SCREEN_CHECKS.map((c) => {
        const Glyph = CHECK_ICONS[c.key];
        const r = results[c.key];
        const reach = checkReach(token, c.key);
        return (
          <li key={c.key} className={r === null ? "unknown" : r ? "pass" : "fail"}>
            <span className="lt-check-icon">
              <Glyph size={18} aria-hidden />
            </span>
            <span>
              <strong>{c.label}</strong>
              <small>{checkLine(token, c.key, extra)}</small>
              {reach !== null && (
                <span className="lt-check-bar" aria-hidden style={{ "--reach": `${reach * 100}%` } as CSSProperties}>
                  <i />
                </span>
              )}
            </span>
            <span className="lt-check-state" aria-label={r === null ? "Not checked" : r ? "Passed" : "Failed"}>
              {r === null ? (
                <QuestionIcon size={16} weight="bold" aria-hidden />
              ) : r ? (
                <CheckIcon size={16} weight="bold" aria-hidden />
              ) : (
                <XIcon size={16} weight="bold" aria-hidden />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A sample token's price and a sample 30-day chart, labelled: it has no pool. */
function SamplePrice({ token }: { token: ScreenToken }) {
  const closes = sampleCloses(token);
  const change = moveOver(closes);
  return (
    <div className="lt-token-pool">
      <div className="lt-token-pool-facts">
        <span>
          <small>Price</small>
          <Num>{price(token.price)}</Num>
        </span>
        {change !== null && (
          <span>
            <small>{closes.length} days</small>
            <Change value={change} percent />
          </span>
        )}
      </div>
      <PriceChart points={closes} label={`${token.symbol}: sample daily close`} />
      <small className="lt-token-pool-note">Sample prices, not market data</small>
    </div>
  );
}

/**
 * The token's main pool: its DEX and price, a 30-day chart of daily closes
 * across the card, and a link to it on GeckoTerminal. A small wait while the
 * detail loads. A sample token has no pool: its sample chart instead.
 */
export function PoolFacts({
  mint,
  symbol,
  detail,
}: {
  mint: string;
  symbol: string;
  detail: ApiTokenDetail | null | undefined;
}) {
  if (isSampleMint(mint)) {
    const sample = sampleTokens.find((t) => t.mint === mint);
    return sample ? <SamplePrice token={sample} /> : null;
  }
  const pool = detail?.pools[0];
  const closes = closesOf(detail ?? null);
  const change = moveOver(closes);
  return detail === undefined ? (
    <p className="lt-token-pool-wait" role="status">
      <CircleNotchIcon size={15} className="lt-spin" aria-hidden /> Loading pool details…
    </p>
  ) : pool ? (
    <div className="lt-token-pool">
      <div className="lt-token-pool-facts">
        <span>
          <small>DEX</small>
          <strong>{dexName(pool.dex)}</strong>
        </span>
        <span>
          <small>Price</small>
          <Num>{price(Number(pool.price_usd))}</Num>
        </span>
        {change !== null && (
          <span>
            <small>{closes.length} days</small>
            <Change value={change} percent />
          </span>
        )}
      </div>
      {closes.length > 1 ? (
        <PriceChart points={closes} label={`${symbol}: daily close`} />
      ) : (
        <small className="lt-token-pool-note">No daily closes yet</small>
      )}
      <a
        className="lt-text-link"
        href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool.address)}`}
        target="_blank"
        rel="noreferrer"
      >
        View on GeckoTerminal <ArrowUpRightIcon size={14} aria-hidden />
      </a>
    </div>
  ) : (
    <p className="lt-token-pool-wait">The backend has no pool details for this token.</p>
  );
}

export function CoinGeckoCredit() {
  return (
    <p className="lt-token-credit">
      <CoinGeckoMark size={14} /> Data by CoinGecko API
    </p>
  );
}

/**
 * What the backend knows about a signal's token, beside the review: its price
 * chart, then each screen check as its value against the limit. Filled green
 * when every check passed, amber when one failed or wasn't checked.
 */
export function TokenFacts({ mint, symbol }: { mint: string; symbol: string }) {
  const { tokens } = useLab();
  const detail = useTokenDetail(mint);
  const sample = isSampleMint(mint);
  const token = tokens.find((t) => t.mint === mint) ?? sampleTokens.find((t) => t.mint === mint);
  const extra = tokenExtra(detail);
  const allPass = !token || Object.values(checkResultsWith(token, extra)).every((r) => r === true);
  return (
    <section className={`lt-token-facts ${allPass ? "pass" : "warn"}`} aria-label={`About ${symbol}`}>
      <header>
        <strong>About {symbol}</strong>
        <small>{sample ? "Sample token, not a real asset" : token ? "From the latest screen run" : "Not in the latest screen run"}</small>
      </header>
      <PoolFacts mint={mint} symbol={symbol} detail={detail} />
      {token && <CheckFacts token={token} extra={extra} />}
      {!sample && <CoinGeckoCredit />}
    </section>
  );
}
