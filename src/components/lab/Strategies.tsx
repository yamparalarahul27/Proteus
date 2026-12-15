"use client";

import Link from "next/link";
import { netPnl, usd, type Book, type BookId } from "@/lib/lab/mock-data";
import { exitPlan } from "@/lib/lab/plan";
import { LineChart, Meter, Slots, Sparkline, type Series } from "./charts";
import { useLab } from "./context";
import { PositionRow } from "./Positions";
import { StopOutcomes } from "./StopOutcomes";
import { Change, CornerMosaic, EmptyState, type Icon, InfoTip, Num, Page, Panel, Tag } from "./ui";
import { FollowSoon } from "./Wallets";
import { repoFile } from "@/lib/lab/wallets";
import { WatchButton } from "./Watch";
import { ArrowLeftIcon, ArrowRightIcon, ArrowUpRightIcon, ChartLineUpIcon, CodeIcon, ClockCountdownIcon, CoinsIcon, FlaskIcon, GaugeIcon, ScalesIcon, ShieldWarningIcon, SignInIcon, SignOutIcon, StrategyIcon, TrafficSignalIcon, TrendUpIcon } from "./icons";

export const SERIES_CLASS: Record<BookId, string> = {
  "calm-rise": "s1",
  "steady-climber": "s2",
  "trending-control": "s3",
};
/** Each strategy's icon: a gauge for low volatility, a rising line for momentum, a flask for the benchmark. */
export const BOOK_ICONS: Record<BookId, Icon> = {
  "calm-rise": GaugeIcon,
  "steady-climber": TrendUpIcon,
  "trending-control": FlaskIcon,
};
export const SERIES_SEED: Record<BookId, number> = {
  "calm-rise": 1,
  "steady-climber": 2,
  "trending-control": 3,
};

/** Stop, trailing-stop trigger and time limit on one percentage scale. */
export function ExitPlan({ book }: { book: Book }) {
  const plan = exitPlan(book);
  const lo = -plan.stopPct - 4;
  const hi = Math.max(plan.armPct ?? 10, 10) + 6;
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return (
    <div className="lt-plan">
      <div className="lt-plan-scale" role="img" aria-label={`Stop at −${plan.stopPct}%${plan.armPct ? `, trailing stop ${plan.trailPct}% below the high after +${plan.armPct}%` : ", no trailing stop"}, closes after ${plan.holdDays} days`}>
        <span className="loss" style={{ left: `${at(-plan.stopPct)}%`, width: `${at(0) - at(-plan.stopPct)}%` }} />
        {plan.armPct !== null && (
          <span className="gain" style={{ left: `${at(0)}%`, width: `${at(plan.armPct) - at(0)}%` }} />
        )}
        <span className="mark stop" style={{ left: `${at(-plan.stopPct)}%` }}>
          <b>−{plan.stopPct}%</b>
          <small>stop</small>
        </span>
        <span className="mark entry" style={{ left: `${at(0)}%` }}>
          <b>0</b>
          <small>entry</small>
        </span>
        {plan.armPct !== null && (
          <span className="mark arm" style={{ left: `${at(plan.armPct)}%` }}>
            <b>+{plan.armPct}%</b>
            <small>trail {plan.trailPct}%</small>
          </span>
        )}
      </div>
      <span className="lt-plan-time">
        <ClockCountdownIcon size={15} aria-hidden /> Closes after {plan.holdDays} {plan.holdDays === 1 ? "day" : "days"}
        {plan.armPct === null && " · no trailing stop"}
      </span>
    </div>
  );
}

/** Whether a strategy also trades from the bot's live wallet. */
function LiveModeTag({ book }: { book: Book }) {
  const live = book.liveMode === "auto";
  return (
    <Tag tone={live ? "positive" : "neutral"} title={live ? "Also trades from the bot’s live wallet" : "Trades on paper only"}>
      {live && <i className="lt-live-dot" aria-hidden />}
      {book.liveMode === "auto" ? "Trades live" : "Paper only"}
    </Tag>
  );
}

/** The strategy's recipe, its rules as code, on GitHub. On the page's band it's a button. */
function ConfigLink({ book, button = false }: { book: Book; button?: boolean }) {
  return (
    <a
      className={button ? "lt-button" : "lt-text-link"}
      href={repoFile(`backend/src/books/recipes/${book.id}.ts`)}
      target="_blank"
      rel="noreferrer"
      title={`${book.name}: its rules as code, on GitHub`}
    >
      <CodeIcon size={15} aria-hidden /> Config <ArrowUpRightIcon size={13} aria-hidden />
    </a>
  );
}

function StrategyCard({ book }: { book: Book }) {
  const { scorecard, equityPoints } = useLab();
  const s = scorecard(book.id);
  return (
    <article className={`lt-card lt-strategy ${SERIES_CLASS[book.id]}`}>
      <CornerMosaic seed={SERIES_SEED[book.id]} />
      <header>
        <div>
          <h3>
            <Link href={`/books/${book.id}`}>{book.name}</Link>
          </h3>
          <span className="lt-tag-row">
            <Tag tone={book.id === "trending-control" ? "neutral" : "brand"}>{book.kind}</Tag>
            <LiveModeTag book={book} />
          </span>
        </div>
        <FollowSoon compact />
      </header>
      <div className="lt-strategy-result">
        <div>
          <Change value={s.net} className="lg" />
          <small>
            {s.pot > 0 ? (
              <>
                <Change value={(s.net / s.pot) * 100} percent /> after costs
              </>
            ) : (
              "No live trades yet"
            )}
          </small>
        </div>
        <Sparkline points={equityPoints(book.id)} width={128} height={40} label={`${book.name} equity`} />
      </div>
      <ExitPlan book={book} />
      <dl className="lt-mini">
        <div>
          <dt>Win rate</dt>
          <dd className="lt-num">{s.closed.length ? `${s.winRate.toFixed(0)}%` : "n/a"}</dd>
        </div>
        <div>
          <dt>Trades</dt>
          <dd className="lt-num">{s.closed.length}</dd>
        </div>
        <div>
          <dt>Open slots</dt>
          <dd>
            <Slots used={s.open.length} total={book.maxSlots} />
          </dd>
        </div>
      </dl>
      <div className="lt-card-foot">
        <Link className="lt-card-link" href={`/books/${book.id}`}>
          Rules and trades <ArrowRightIcon size={15} />
        </Link>
        <ConfigLink book={book} />
      </div>
    </article>
  );
}

export function Strategies() {
  const { books, scorecard, drawdown, equityPoints, view } = useLab();
  const series: Series[] = books.map((b) => ({
    id: b.id,
    label: b.name,
    points: equityPoints(b.id),
    className: SERIES_CLASS[b.id],
    dashed: b.id === "trending-control",
  }));
  const rows: { label: string; hint?: string; values: (b: Book) => React.ReactNode }[] = [
    { label: "Net result", values: (b) => <Change value={scorecard(b.id).net} /> },
    { label: "Realized", values: (b) => <Change value={scorecard(b.id).realized} /> },
    {
      label: "Unrealized",
      hint: "Open positions marked at the latest price, minus entry fees. Exit fees are not paid yet.",
      values: (b) => <Change value={scorecard(b.id).unrealized} />,
    },
    { label: "Fees paid", values: (b) => <span className="lt-num">{usd(scorecard(b.id).fees)}</span> },
    {
      label: "Max drawdown",
      hint: "Largest fall from a peak, measured at closed trades and the latest mark.",
      values: (b) => <span className="lt-num">−{drawdown(b.id).toFixed(2)}%</span>,
    },
    {
      label: "Market filter",
      values: (b) =>
        b.id === "trending-control" ? <Tag>Ignored</Tag> : <Tag tone="brand" icon={TrafficSignalIcon}>Risk on only</Tag>,
    },
  ];
  return (
    <Page
      title="Strategies"
      sub={
        view === "live"
          ? "Three rule sets, open source. In the live wallet, only strategies set to trade live put in real money."
          : "Three rule sets, open source. Same tokens, same capital, same costs."
      }
    >
      <Panel
        title="Equity after costs"
        icon={ChartLineUpIcon}
        hint={
          view === "live"
            ? "Real swaps from the bot’s live wallet, from $0: each line is what a strategy has made or lost live."
            : "Each strategy starts with the same paper capital. Trending Control buys whatever is trending, with no market filter, so it shows what the rules add."
        }
        action={
          <ul className="lt-series-key">
            {series.map((s) => (
              <li key={s.id}>
                <i className={`swatch ${s.className} ${s.dashed ? "dashed" : ""}`} />
                {s.label}
              </li>
            ))}
          </ul>
        }
      >
        <LineChart series={series} label={`${view === "live" ? "Live" : "Paper"} equity for each strategy over time`} />
      </Panel>
      <div className="lt-grid three">
        {books.map((b) => (
          <StrategyCard key={b.id} book={b} />
        ))}
      </div>
      <Panel title="Side by side" icon={ScalesIcon} tour="compare">
        <div className="lt-scroll">
          <table className="lt-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="lt-sr">Measure</span>
                </th>
                {books.map((b) => (
                  <th scope="col" key={b.id}>
                    <Link href={`/books/${b.id}`}>{b.name}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">
                    {r.label}
                    {r.hint && <InfoTip>{r.hint}</InfoTip>}
                  </th>
                  {books.map((b) => (
                    <td key={b.id}>{r.values(b)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </Page>
  );
}

export function StrategyDetail({ bookId }: { bookId: BookId }) {
  const { books, scorecard, drawdown, equityPoints, positions, regime, view } = useLab();
  const book = books.find((b) => b.id === bookId);
  if (!book)
    return (
      <Page title="Strategy not found">
        <EmptyState icon={StrategyIcon} title="The backend doesn’t list this strategy">
          <Link href="/books">See all strategies</Link>
        </EmptyState>
      </Page>
    );
  const s = scorecard(book.id);
  const control = book.id !== "trending-control";
  const series: Series[] = [
    { id: book.id, label: book.name, points: equityPoints(book.id), className: SERIES_CLASS[book.id] },
    ...(control
      ? [
          {
            id: "trending-control",
            label: "Trending Control",
            points: equityPoints("trending-control"),
            className: "s3",
            dashed: true,
          },
        ]
      : []),
  ];
  const mine = positions
    .filter((p) => p.bookId === book.id)
    .sort((a, b) => Number(!!a.closedAt) - Number(!!b.closedAt) || Date.parse(b.openedAt) - Date.parse(a.openedAt));
  const wins = s.closed.filter((p) => netPnl(p) > 0).length;
  return (
    <Page
      title={book.name}
      sub={book.description}
      back={
        <Link className="lt-back" href="/books">
          <ArrowLeftIcon size={16} aria-hidden /> Strategies
        </Link>
      }
      actions={
        <>
          <Tag tone={control ? "brand" : "neutral"}>{book.kind}</Tag>
          <LiveModeTag book={book} />
          <ConfigLink book={book} button />
          <WatchButton book={book} />
          <FollowSoon />
        </>
      }
    >
      <div className="lt-stat-row">
        <div className="lt-stat">
          <span>Net result</span>
          <Change value={s.net} className="lg" />
          <small>
            {view !== "live" ? (
              <>
                <Change value={(s.net / s.pot) * 100} percent /> of {usd(s.pot, 0)}
              </>
            ) : s.pot > 0 ? (
              <>
                <Change value={(s.net / s.pot) * 100} percent /> of {usd(s.pot)} traded live
              </>
            ) : (
              "No live trades yet"
            )}
          </small>
        </div>
        <div className="lt-stat">
          <span>Win rate</span>
          <Num className="lg">{s.closed.length ? `${s.winRate.toFixed(0)}%` : "n/a"}</Num>
          <small>
            {wins} of {s.closed.length} closed trades
          </small>
        </div>
        <div className="lt-stat">
          <span>Max drawdown</span>
          <Num className="lg">−{drawdown(book.id).toFixed(2)}%</Num>
          <small>at closed trades</small>
        </div>
        <div className="lt-stat">
          <span>Fees paid</span>
          <Num className="lg">{usd(s.fees)}</Num>
          <small>modeled on every fill</small>
        </div>
      </div>

      <div className="lt-grid detail">
        <Panel
          title="Equity after costs"
          icon={ChartLineUpIcon}
          action={
            <ul className="lt-series-key">
              {series.map((x) => (
                <li key={x.id}>
                  <i className={`swatch ${x.className} ${x.dashed ? "dashed" : ""}`} />
                  {x.label}
                </li>
              ))}
            </ul>
          }
        >
          <LineChart series={series} label={`${book.name} equity over time${control ? ", with Trending Control for comparison" : ""}`} />
        </Panel>
        <Panel title="The rules" icon={StrategyIcon}>
          <div className="lt-rule">
            <SignInIcon size={18} aria-hidden />
            <div>
              <strong>Buy when</strong>
              <p>{book.entry}</p>
            </div>
          </div>
          <div className="lt-rule">
            <SignOutIcon size={18} aria-hidden />
            <div>
              <strong>Sell when</strong>
              <ExitPlan book={book} />
            </div>
          </div>
        </Panel>
      </div>

      <StopOutcomes key={book.id} book={book} />

      <Panel
        title="Risk limits"
        icon={GaugeIcon}
        hint={
          view === "live"
            ? "Read-only. These are the paper limits; the live wallet has its own, smaller ones, set in backend/src/config/settings.ts."
            : "Read-only. Set by the backend for every strategy."
        }
      >
        <div className="lt-limits">
          <div>
            <span>Capital in use{view === "live" ? " · live" : ""}</span>
            {view === "live" ? (
              <>
                <Num className="md">{usd(s.deployed)}</Num>
                <small>in open live trades</small>
              </>
            ) : (
              <>
                <Num className="md">
                  {usd(s.deployed, 0)} <small>of {usd(book.pot, 0)}</small>
                </Num>
                <Meter value={s.deployed} max={book.pot} label="Capital in use" />
              </>
            )}
          </div>
          <div>
            <span>Open positions</span>
            <Num className="md">
              {s.open.length} <small>of {book.maxSlots}</small>
            </Num>
            <Slots used={s.open.length} total={book.maxSlots} />
          </div>
          <div>
            <span>Risk per trade</span>
            <Num className="md">{usd(book.risk, 0)}</Num>
            <small>planned loss at the fixed stop</small>
          </div>
          <div>
            <span>Daily loss brake</span>
            <Num className="md">−{usd(book.dailyBrake, 0)}</Num>
            <small>stops new buys for the UTC day</small>
          </div>
          <div>
            <span>Price impact cap</span>
            <Num className="md">{regime.impactCapPct === null ? "n/a" : `${regime.impactCapPct.toFixed(2)}%`}</Num>
            <small>applies to buys, not exits</small>
          </div>
        </div>
      </Panel>

      <Panel title="Trades" icon={CoinsIcon} action={<Link className="lt-text-link" href={`/positions?book=${book.id}`}>All in Positions <ArrowRightIcon size={14} aria-hidden /></Link>} className="flush-body">
        {mine.length ? (
          <ul className="lt-rows">
            {mine.map((p) => (
              <PositionRow key={p.id} p={p} href={`/positions?${p.closedAt ? "status=closed&" : ""}position=${p.id}`} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={ShieldWarningIcon} title="No trades yet">
            {control
              ? "This strategy buys only in a risk-on market, after a token passes every safety check."
              : "Trending Control buys trending tokens that pass the safety checks."}
          </EmptyState>
        )}
      </Panel>
    </Page>
  );
}
