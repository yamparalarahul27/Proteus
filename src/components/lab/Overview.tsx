"use client";

import Link from "next/link";
import { usd } from "@/lib/lab/mock-data";
import { costBridge, impactCost } from "@/lib/lab/plan";
import { proofDay, proofSummary, shortHash } from "@/lib/lab/proofs";
import { CurveArea, FluidSparkline, Meter, Slots, Waterfall } from "./charts";
import { useLab, useShell } from "./context";
import { GUIDE } from "./Guide";
import { PositionRow } from "./Positions";
import { ProofStreak, useProofs } from "./Proofs";
import { CheckDots } from "./Screener";
import { WatchCard } from "./Watch";
import { Change, CopyButton, EmptyState, Num, Page, Panel, Solana, Tag, TokenMark, useHydrated, useStored } from "./ui";
import { ArrowRightIcon, ArrowUpRightIcon, CheckCircleIcon, CoinsIcon, CalendarBlankIcon, CompassIcon, MinusCircleIcon, PowerIcon, ReceiptIcon, SealCheckIcon, ShieldCheckIcon, StrategyIcon, TrafficSignalIcon, XCircleIcon, XIcon } from "./icons";

const utcRange = (start: string, end: string) => {
  const f = (at: string) =>
    new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(at));
  return `${f(start)} to ${f(end)}`;
};

/** "07 Dec, 08:30", in UTC. */
const utcStamp = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(new Date(at));

/** Whether one market rule holds: met, not met, or no reading. */
function RuleMark({ ok }: { ok: boolean | null }) {
  if (ok === null) return <MinusCircleIcon className="lt-rule-mark none" size={18} weight="fill" aria-label="No reading" />;
  return ok ? (
    <CheckCircleIcon className="lt-rule-mark met" size={18} weight="fill" aria-label="Met" />
  ) : (
    <XCircleIcon className="lt-rule-mark unmet" size={18} weight="fill" aria-label="Not met" />
  );
}

/**
 * SOL against its 3-day average: the average is the centre tick, the dot is
 * the price, and the bar between them is the gap. The scale widens to keep
 * the dot inside.
 */
function SolGauge({ gap }: { gap: number }) {
  const span = Math.max(5, Math.ceil(Math.abs(gap) * 1.25));
  const at = 50 + (gap / span) * 50;
  return (
    <span className={`lt-sol-gauge ${gap >= 0 ? "up" : "down"}`} aria-hidden>
      <i className="fill" style={{ left: `${Math.min(50, at)}%`, width: `${Math.abs(at - 50)}%` }} />
      <i className="avg" />
      <i className="dot" style={{ left: `${at}%` }} />
    </span>
  );
}

/**
 * Eligible tokens up over 24 hours, one segment each, with a mark at half.
 * Too many to draw one by one becomes a plain meter.
 */
function BreadthBar({ up, count, pct }: { up: number | null; count: number | null; pct: number }) {
  if (up === null || count === null || count < 1 || count > 30) {
    return <Meter value={pct} max={100} tone={pct > 50 ? "positive" : "warning"} label="Share of eligible tokens up in 24 hours" />;
  }
  return (
    <span className="lt-breadth" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} className={i < up ? "up" : ""} />
      ))}
      <b className="half" />
    </span>
  );
}

export function Overview() {
  const lab = useLab();
  const { books, positions, tokens, regime: r, scorecard, equityPoints, since, end, live, view } = lab;
  const s = scorecard();
  const impact = impactCost(positions);
  // Rounded to the cent as shown, so the bridge adds up to the headline.
  const bridge = costBridge(s.net, [s.fees, impact]);
  const { openGuide } = useShell();
  const hydrated = useHydrated();
  const [guideCard, setGuideCard] = useStored("lab:guide-card");
  const { source } = useProofs();
  const proofs = proofSummary(source.proofs);
  const ranked = [...books].sort((a, b) => scorecard(b.id).net - scorecard(a.id).net);
  const passed = tokens.filter((t) => t.passed);
  const open = s.open
    .slice()
    .sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
  const on = r.state === "RISK_ON";
  const solGap = r.solPrice !== null && r.sol3dAvg ? (r.solPrice / r.sol3dAvg - 1) * 100 : null;
  const solOk = r.solPrice !== null && r.sol3dAvg !== null ? r.solPrice > r.sol3dAvg : null;
  const breadthOk = r.breadthPct !== null ? r.breadthPct > 50 : null;

  return (
    <Page
      title="Overview"
      sub={`${utcRange(since, end)} · all strategies · ${view === "live" ? "live wallet" : "paper"}`}
    >
      <WatchCard />
      {hydrated && guideCard === null && (
        <div className="lt-guide-card">
          <span className="lt-guide-card-icon">
            <CompassIcon size={22} weight="duotone" aria-hidden />
          </span>
          <div>
            <strong>New here?</strong>
            <span>Six steps, about a minute: from a trending token to running your own bot.</span>
          </div>
          <ol aria-hidden>
            {GUIDE.map((g) => {
              const GIcon = g.icon;
              return (
                <li key={g.title} title={g.title}>
                  <GIcon size={16} />
                </li>
              );
            })}
          </ol>
          <button type="button" className="lt-button primary" onClick={() => openGuide(0)}>
            Start the guide
          </button>
          <button
            type="button"
            className="lt-icon-button"
            aria-label="Hide this tip"
            onClick={() => setGuideCard("hidden")}
          >
            <XIcon size={16} aria-hidden />
          </button>
        </div>
      )}

      <div className="lt-grid overview">
        <Panel
          className="span-2 lt-hero"
          title="Net result after costs"
          icon={ReceiptIcon}
          hint={
            view === "live"
              ? "Real swaps from the bot’s live wallet. The percentage is on the capital those trades put in. Fees and price impact are inside the fill prices. Amounts are rounded to the cent so the rows add up."
              : "Paper results for all three strategies. Fees are charged on every fill. Price impact is estimated from each entry quote and is already inside the fill prices. Amounts are rounded to the cent so the rows add up."
          }
        >
          <div className="lt-hero-body">
            <div className="lt-hero-number">
              <Change value={s.net} className="xxl" />
              <span>
                {view !== "live" ? (
                  <>
                    <Change value={(s.net / s.pot) * 100} percent /> on {usd(s.pot, 0)} paper capital
                  </>
                ) : s.pot > 0 ? (
                  <>
                    <Change value={(s.net / s.pot) * 100} percent /> on {usd(s.pot)} capital traded live
                  </>
                ) : (
                  "No live trades yet"
                )}
              </span>
              <dl className="lt-mini">
                <div>
                  <dt>Win rate</dt>
                  <dd className="lt-num">{s.closed.length ? `${s.winRate.toFixed(0)}%` : "n/a"}</dd>
                </div>
                <div>
                  <dt>Closed</dt>
                  <dd className="lt-num">{s.closed.length}</dd>
                </div>
                <div>
                  <dt>Open</dt>
                  <dd className="lt-num">{s.open.length}</dd>
                </div>
              </dl>
            </div>
            <Waterfall
              label={`Before costs ${usd(bridge.before)}, minus ${usd(bridge.costs[0])} fees and about ${usd(bridge.costs[1])} price impact, leaves ${usd(bridge.net)}`}
              start={{ label: "Before costs", value: bridge.before }}
              costs={[
                { label: "Fees", value: bridge.costs[0] },
                { label: "Price impact", value: bridge.costs[1] },
              ]}
            />
          </div>
          <div className="lt-hero-curve">
            <CurveArea
              points={equityPoints()}
              height={84}
              label={`Equity across all strategies, ${s.net >= 0 ? "up" : "down"} ${usd(Math.abs(s.net))} after costs`}
            />
          </div>
        </Panel>

        <Panel
          title="Market"
          tour="market"
          icon={TrafficSignalIcon}
          className={`lt-market ${on ? "on" : r.state ? "off" : "none"}`}
          hint="Risk on when SOL is above its 3-day average and most eligible tokens are up over 24 hours. Strategies buy only when it is on."
        >
          <div className="lt-market-state">
            <span className="lt-signal" aria-hidden>
              <i data-lamp="red" />
              <i data-lamp="amber" />
              <i data-lamp="green" />
            </span>
            <div>
              <strong>{on ? "Risk on" : r.state ? "Risk off" : "No reading"}</strong>
              <span>{on ? "Strategies can buy" : r.state ? "Strategies are waiting" : "Treated as risk off"}</span>
            </div>
          </div>
          <ul className="lt-market-rules" aria-label="What decides it">
            <li>
              <RuleMark ok={solOk} />
              <div>
                <span className="lt-rule-head">
                  <span>SOL above its 3-day average</span>
                  {solGap !== null && <Change value={solGap} percent />}
                </span>
                {solGap !== null && <SolGauge gap={solGap} />}
                <small>
                  {r.solPrice === null ? "No price yet" : `${usd(r.solPrice)} now`}
                  {r.sol3dAvg !== null && ` · average ${usd(r.sol3dAvg)}`}
                </small>
              </div>
            </li>
            <li>
              <RuleMark ok={breadthOk} />
              <div>
                <span className="lt-rule-head">
                  <span>More than half of eligible tokens up</span>
                  {r.breadthUp !== null && r.breadthCount !== null && (
                    <Num>
                      {r.breadthUp} of {r.breadthCount}
                    </Num>
                  )}
                </span>
                {r.breadthPct !== null && <BreadthBar up={r.breadthUp} count={r.breadthCount} pct={r.breadthPct} />}
                <small>{r.breadthPct === null ? "No reading yet" : `${Math.round(r.breadthPct)}% up over 24 hours`}</small>
              </div>
            </li>
          </ul>
          {r.state === "RISK_OFF" && solOk && breadthOk && (
            <p className="lt-market-note">
              It also needs enough eligible tokens to judge, and {r.breadthCount === 1 ? "there is 1" : `there are ${r.breadthCount ?? 0}`}.
            </p>
          )}
          {r.at && <p className="lt-market-at">Last reading {utcStamp(r.at)} UTC · every 15 minutes</p>}
          {r.killSwitch && (
            <p className="lt-callout negative">
              <PowerIcon size={17} aria-hidden />
              <span>Kill switch on: no new buys anywhere.</span>
            </p>
          )}
        </Panel>

        <Panel
          className="span-2"
          title="Strategies"
          icon={StrategyIcon}
          action={
            <Link className="lt-text-link" href="/books">
              Compare <ArrowRightIcon size={14} />
            </Link>
          }
        >
          <ul className="lt-race">
            {ranked.map((b) => {
              const bs = scorecard(b.id);
              return (
                <li key={b.id}>
                  <Link href={`/books/${b.id}`} className="lt-race-row">
                    <span className="lt-race-name">
                      <strong>{b.name}</strong>
                      <small>{b.kind}</small>
                    </span>
                    <FluidSparkline
                      points={equityPoints(b.id)}
                      height={44}
                      live={lab.status === "live"}
                      label={`${b.name} equity`}
                    />
                    {bs.pot > 0 ? (
                      <span className="lt-race-net">
                        <Change value={(bs.net / bs.pot) * 100} percent />
                        <small>
                          <Change value={bs.net} />
                        </small>
                      </span>
                    ) : (
                      // Live view: a strategy that hasn't traded live has nothing to show.
                      <span className="lt-race-net">
                        <small>No live trades</small>
                      </span>
                    )}
                    <span className="lt-race-slots">
                      <Slots used={bs.open.length} total={b.maxSlots} />
                      <small>{bs.open.length} open</small>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel
          title="Safety screen"
          icon={ShieldCheckIcon}
          action={
            <Link className="lt-text-link" href="/screener">
              Screener <ArrowRightIcon size={14} />
            </Link>
          }
        >
          <div className="lt-screen-mini">
            <div>
              <Num className="xl">{passed.length}</Num>
              <span>of {tokens.length.toLocaleString("en-US")} trending tokens passed the screen</span>
            </div>
            <Meter value={passed.length} max={Math.max(tokens.length, 1)} tone="positive" label="Share of tokens that passed" />
          </div>
          <ul className="lt-screen-list" data-kubai-still>
            {tokens.slice(0, 5).map((t) => (
              <li key={t.mint}>
                <Link href={`/screener?token=${encodeURIComponent(t.mint)}`}>
                  <span className="lt-screen-token">
                    <TokenMark symbol={t.symbol} image={t.image} size={24} />
                    <strong>{t.symbol}</strong>
                  </span>
                  <CheckDots token={t} />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          className="span-2 flush-body"
          title="Open positions"
          icon={CoinsIcon}
          action={
            <Link className="lt-text-link" href="/positions">
              All positions <ArrowRightIcon size={14} />
            </Link>
          }
        >
          {open.length ? (
            <ul className="lt-rows" data-kubai-still>
              {open.slice(0, 5).map((p) => (
                <PositionRow key={p.id} p={p} href={`/positions?position=${p.id}`} />
              ))}
            </ul>
          ) : view === "live" ? (
            <EmptyState icon={CoinsIcon} title="No open live positions">
              The live wallet holds nothing right now. Closed live trades are in Positions, each linked to Solscan.
            </EmptyState>
          ) : (
            <EmptyState icon={on ? CoinsIcon : TrafficSignalIcon} title="No open positions">
              {on
                ? "Nothing passed the screen and an entry rule at the same time. Strategies check again on every run."
                : "The market is risk off, so the strategies are waiting for it to turn."}
            </EmptyState>
          )}
        </Panel>

        <Panel
          className="lt-sealed"
          title={
            <>
              Sealed on <Solana />
            </>
          }
          icon={SealCheckIcon}
          action={
            <Link className="lt-text-link" href="/proofs">
              Verify <ArrowRightIcon size={14} />
            </Link>
          }
        >
          {source.proofs.length ? (
            <>
              <div className="lt-screen-mini">
                <div>
                  <Num className="xl">{source.proofs.length}</Num>
                  <span>
                    {source.proofs.length === 1 ? "day" : "days"} of trades hashed
                    {proofs.open ? (
                      <>
                        , {proofs.posted} posted on <Solana />, {proofs.open} waiting
                      </>
                    ) : (
                      <>
                        , all posted on <Solana />
                      </>
                    )}
                  </span>
                </div>
              </div>
              <ProofStreak proofs={source.proofs} />
              {source.proofs[0] && (
                <p className="lt-proof-latest">
                  <span>{proofDay(source.proofs[0].day)}</span>
                  <code title={source.proofs[0].sha256}>{shortHash(source.proofs[0].sha256, 14)}</code>
                  <CopyButton value={source.proofs[0].sha256} label="day's hash" />
                  {source.proofs[0].explorer_url && (
                    <a href={source.proofs[0].explorer_url} target="_blank" rel="noreferrer" aria-label="View on Solscan">
                      <ArrowUpRightIcon size={14} />
                    </a>
                  )}
                </p>
              )}
            </>
          ) : (
            <EmptyState icon={CalendarBlankIcon} title={source.status === "loading" ? "Loading proofs…" : "No sealed day yet"}>
              {source.status === "error"
                ? "Proofs did not load. Open Proofs to retry."
                : "The first hash is posted at 00:05 UTC after a full day of trading."}
            </EmptyState>
          )}
          {!live && <Tag tone="warning">Sample proof</Tag>}
        </Panel>
      </div>
    </Page>
  );
}
