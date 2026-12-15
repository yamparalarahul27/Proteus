"use client";

import Link from "next/link";
import {
  netPnl,
  price,
  timestamp,
  usd,
  type Position,
} from "@/lib/lab/mock-data";
import { holding, positionLevels } from "@/lib/lab/plan";
import { shortAddress } from "@/lib/lab/wallet";
import { LIVE_WALLET, solscanAccount, solscanTx } from "@/lib/lab/wallets";
import { Ladder, TimeRing } from "./charts";
import { useLab } from "./context";
import {
  Change,
  EmptyState,
  InfoTip,
  Num,
  Page,
  SearchBox,
  Segmented,
  SidePanel,
  SolanaMark,
  Tag,
  TokenName,
  duration,
  useQueryState,
  type Icon,
  type Tone,
} from "./ui";
import { ModeTag } from "./Wallets";
import { ArrowRightIcon, ArrowUpRightIcon, CaretRightIcon, ClockCountdownIcon, CoinsIcon, FlaskIcon, FunnelIcon, HandIcon, PowerIcon, ReceiptIcon, ShieldWarningIcon, TrafficSignalIcon, TrendUpIcon } from "./icons";

export const EXIT_META: Record<string, { icon: Icon; tone: Tone }> = {
  "Stop hit": { icon: ShieldWarningIcon, tone: "negative" },
  "Trailing stop": { icon: TrendUpIcon, tone: "positive" },
  "Time limit": { icon: ClockCountdownIcon, tone: "neutral" },
  "Kill switch": { icon: PowerIcon, tone: "warning" },
  Manual: { icon: HandIcon, tone: "neutral" },
};

export function PositionRow({
  p,
  onSelect,
  href,
}: {
  p: Position;
  onSelect?: (p: Position) => void;
  href?: string;
}) {
  const { bookFor, end } = useLab();
  const book = bookFor(p.bookId);
  const levels = positionLevels(p, book);
  const time = holding(p, end);
  const pnl = netPnl(p);
  const exit = p.exitReason ? EXIT_META[p.exitReason] : undefined;
  const body = (
    <>
      <TokenName
        symbol={p.symbol}
        image={p.image}
        sub={
          <>
            {book.name} <ModeTag mode={p.mode} />
          </>
        }
      />
      <span className="lt-pos-ladder">
        <Ladder
          stop={levels.stop}
          entry={p.entry}
          mark={p.mark}
          high={p.high}
          arm={levels.armed ? null : levels.arm}
          closed={!!p.closedAt}
        />
      </span>
      <span className="lt-pos-pnl">
        <Change value={pnl} />
        <small>
          <Change value={(pnl / p.cost) * 100} percent />
        </small>
      </span>
      <span className="lt-pos-time">
        {p.closedAt ? (
          exit ? (
            <Tag tone={exit.tone} icon={exit.icon}>
              {p.exitReason}
            </Tag>
          ) : (
            <Tag>{p.exitReason ?? "Closed"}</Tag>
          )
        ) : (
          <TimeRing share={time.share}>
            <small>{duration(time.leftMs)} left</small>
          </TimeRing>
        )}
      </span>
      <CaretRightIcon size={16} className="lt-row-caret" aria-hidden />
    </>
  );
  const label = `${p.symbol} ${p.name}, ${book.name}, ${p.mode === "live" ? "live" : "paper"}, ${p.closedAt ? "closed" : "open"}, net ${usd(pnl)}`;
  return (
    <li>
      {href ? (
        <Link className="lt-row lt-pos-row" href={href} aria-label={label}>
          {body}
        </Link>
      ) : (
        <button type="button" className="lt-row lt-pos-row" onClick={() => onSelect?.(p)} aria-label={label}>
          {body}
        </button>
      )}
    </li>
  );
}

export function Positions() {
  const { positions, books, regime, live, bookFor, view } = useLab();
  // The cards count one wallet's trades, and say which.
  const scope = view === "live" ? "live" : "paper";
  const { params, set, reset } = useQueryState();
  const status = params.get("status") === "closed" ? "closed" : "open";
  const book = books.some((b) => b.id === params.get("book")) ? params.get("book")! : "all";
  const q = params.get("q") || "";
  const selected = positions.find((p) => p.id === params.get("position")) ?? null;
  const inStatus = positions.filter((p) => Boolean(p.closedAt) === (status === "closed"));
  const rows = inStatus
    .filter(
      (p) =>
        (book === "all" || p.bookId === book) &&
        `${p.symbol} ${p.name}`.toLowerCase().includes(q.toLowerCase()),
    )
    .sort((a, b) => Date.parse(b.closedAt ?? b.openedAt) - Date.parse(a.closedAt ?? a.openedAt));
  const total = rows.reduce((n, p) => n + netPnl(p), 0);
  const wins = rows.filter((p) => netPnl(p) > 0).length;
  const filtered = book !== "all" || q;

  return (
    <Page
      title="Positions"
      sub={
        scope === "live" ? (
          <>
            The bot’s live wallet,{" "}
            <a className="lt-num" href={solscanAccount(LIVE_WALLET)} target="_blank" rel="noreferrer">
              {shortAddress(LIVE_WALLET)}
            </a>
            . Real swaps, each linked to Solscan, with the stop set before every buy.
          </>
        ) : (
          "Every position has its stop, trailing stop and time limit set before it opens."
        )
      }
    >
      <div className="lt-stat-row">
        <div className="lt-stat">
          <span>
            {status === "open" ? "Open now" : "Closed trades"} · {scope}
          </span>
          <Num className="lg">{rows.length}</Num>
        </div>
        <div className="lt-stat">
          <span>
            {status === "open" ? "Unrealized, after entry fees" : "Realized, after all fees"} · {scope}
          </span>
          <Change value={total} className="lg" />
        </div>
        {status === "open" ? (
          <div className="lt-stat">
            <span>Capital in use · {scope}</span>
            <Num className="lg">{usd(rows.reduce((n, p) => n + p.cost, 0), 0)}</Num>
          </div>
        ) : (
          <div className="lt-stat">
            <span>Win rate · {scope}</span>
            <Num className="lg">{rows.length ? Math.round((wins / rows.length) * 100) : 0}%</Num>
          </div>
        )}
      </div>

      <div className="lt-toolbar">
        <Segmented
          label="Position status"
          value={status}
          onChange={(v) => set({ status: v === "open" ? null : v })}
          options={[
            { value: "open", label: "Open", count: positions.filter((p) => !p.closedAt).length },
            { value: "closed", label: "History", count: positions.filter((p) => p.closedAt).length },
          ]}
        />
        <div className="lt-chips" role="group" aria-label="Strategy">
          {[{ id: "all", name: "All strategies" }, ...books].map((b) => (
            <button
              key={b.id}
              type="button"
              className="lt-chip"
              aria-pressed={book === b.id}
              onClick={() => set({ book: b.id })}
            >
              {b.name}
            </button>
          ))}
        </div>
        <SearchBox value={q} onChange={(v) => set({ q: v })} />
      </div>

      <section className="lt-panel flush" aria-label={status === "open" ? "Open positions" : "Trade history"} data-tour="positions">
        {status === "open" && rows.length > 0 && (
          <div className="lt-legend" aria-hidden>
            <span><i className="stop" /> Stop</span>
            <span><i className="entry" /> Entry</span>
            <span><i className="now" /> Price now</span>
            <span><i className="arm" /> Trailing stop arms</span>
            <InfoTip label="How to read the bar">
              The bar runs from the stop to the highest price so far. Green or red shows the move since entry. If the price reaches the trailing-stop mark, the stop starts following the high.
            </InfoTip>
          </div>
        )}
        {rows.length ? (
          <ul className="lt-rows" data-kubai-still>
            {rows.map((p) => (
              <PositionRow key={p.id} p={p} onSelect={() => set({ position: p.id })} />
            ))}
          </ul>
        ) : filtered ? (
          <EmptyState
            icon={FunnelIcon}
            title={q ? `Nothing matches “${q}”` : "No positions for this strategy"}
            action={
              <button type="button" className="lt-button" onClick={reset}>
                Clear filters
              </button>
            }
          >
            {status === "open"
              ? "Try another token or strategy, or look in History."
              : "Try another token or strategy."}
          </EmptyState>
        ) : status === "open" ? (
          scope === "live" ? (
            <EmptyState icon={CoinsIcon} title="No open live positions">
              The live wallet holds nothing right now. Its trades show here, each with its swaps on Solscan.
            </EmptyState>
          ) : (
          <EmptyState
            icon={regime.state === "RISK_OFF" ? TrafficSignalIcon : CoinsIcon}
            title="No open positions"
            action={
              <Link className="lt-button" href="/screener">
                See today’s screen <ArrowRightIcon size={15} />
              </Link>
            }
          >
            {regime.state === "RISK_OFF"
              ? "The market is risk off, so the strategies are waiting. Trending Control can still buy."
              : "A strategy buys when a token passes every safety check and meets its entry rule. Nothing qualifies right now."}
          </EmptyState>
          )
        ) : (
          <EmptyState icon={ClockCountdownIcon} title={scope === "live" ? "No live trades yet" : "No closed trades yet"}>
            Positions land here when they hit a stop, a trailing stop or their time limit.
          </EmptyState>
        )}
      </section>

      <SidePanel
        open={!!selected}
        onClose={() => set({ position: null })}
        icon={CoinsIcon}
        title={selected ? `${selected.symbol} position` : "Position"}
        sub={selected ? `${bookFor(selected.bookId).name} · ${selected.id}` : undefined}
      >
        {selected && <PositionDetail p={selected} live={live} />}
      </SidePanel>
    </Page>
  );
}

/** "7 days", or "1d 12h" when the limit isn't a whole number of days. */
const limitText = (ms: number) =>
  ms % 86_400_000 === 0
    ? `${ms / 86_400_000} ${ms === 86_400_000 ? "day" : "days"}`
    : duration(ms);

function PositionDetail({ p, live }: { p: Position; live: boolean }) {
  const { bookFor, end } = useLab();
  const book = bookFor(p.bookId);
  const levels = positionLevels(p, book);
  const time = holding(p, end);
  const pnl = netPnl(p);
  const exit = p.exitReason ? EXIT_META[p.exitReason] : undefined;
  const qty = p.cost / p.entry;
  return (
    <div className="lt-detail">
      <div className="lt-detail-hero">
        <TokenName symbol={p.symbol} image={p.image} sub={p.name} size={40} />
        <span className="lt-detail-tags">
          <ModeTag mode={p.mode} />
          {p.closedAt ? (
            <Tag tone={exit?.tone} icon={exit?.icon}>{p.exitReason ?? "Closed"}</Tag>
          ) : (
            <Tag tone="positive">Open</Tag>
          )}
        </span>
      </div>
      <div className="lt-detail-pnl">
        <Change value={pnl} className="xl" />
        <span>
          <Change value={(pnl / p.cost) * 100} percent /> on {usd(p.cost)} entry capital
          {p.closedAt ? ", after all fees" : ", after the entry fee"}
        </span>
      </div>
      <div className="lt-detail-ladder">
        <Ladder
          stop={levels.stop}
          entry={p.entry}
          mark={p.mark}
          high={p.high}
          arm={levels.arm}
          closed={!!p.closedAt}
          large
        />
        <dl className="lt-ladder-key">
          <div><dt><i className="stop" />Stop</dt><dd className="lt-num">{price(levels.stop)}</dd></div>
          <div><dt><i className="entry" />Entry</dt><dd className="lt-num">{price(p.entry)}</dd></div>
          <div><dt><i className="now" />{p.closedAt ? "Exit" : "Now"}</dt><dd className="lt-num">{price(p.mark)}</dd></div>
          <div><dt><i className="high" />High</dt><dd className="lt-num">{price(p.high)}</dd></div>
          {levels.arm !== null && (
            <div>
              <dt><i className="arm" />Trail arms</dt>
              <dd className="lt-num">{price(levels.arm)}</dd>
            </div>
          )}
        </dl>
        {levels.armed && levels.trailStop !== null && !p.closedAt && (
          <p className="lt-callout positive">
            <TrendUpIcon size={17} aria-hidden />
            <span>Trailing stop is armed. It now sits at <b className="lt-num">{price(levels.trailStop)}</b>.</span>
          </p>
        )}
      </div>
      <ol className="lt-timeline">
        <li>
          <strong>Opened</strong>
          <span className="lt-num">{timestamp(p.openedAt)}</span>
        </li>
        {p.closedAt ? (
          <li className="end">
            <strong>{p.exitReason ?? "Closed"}</strong>
            <span className="lt-num">{timestamp(p.closedAt)}</span>
            <small>Held {duration(time.heldMs)}</small>
          </li>
        ) : (
          <li className="pending">
            <strong>Time limit</strong>
            <span className="lt-num">{timestamp(time.limitAt)}</span>
            <small>{duration(time.leftMs)} left of {limitText(time.limitMs)}</small>
          </li>
        )}
      </ol>
      <dl className="lt-facts">
        <div><dt>Quantity</dt><dd className="lt-num">{qty.toLocaleString("en-US", { maximumFractionDigits: 2 })} {p.symbol}</dd></div>
        <div><dt>Entry capital</dt><dd className="lt-num">{usd(p.cost)}</dd></div>
        <div>
          <dt>
            <ReceiptIcon size={15} aria-hidden /> {p.closedAt ? "Round-trip fees" : "Entry fee"}
          </dt>
          <dd className="lt-num">{usd(p.fees)}</dd>
        </div>
        <div>
          <dt>
            Entry price impact
            <InfoTip>How far the quoted fill moved the price. It is already inside the entry price.</InfoTip>
          </dt>
          <dd className="lt-num">{p.impact.toFixed(2)}%</dd>
        </div>
        <div>
          <dt>
            Time limit
            <InfoTip>Fixed when the position opened, like its stop. Later strategy changes don’t move either.</InfoTip>
          </dt>
          <dd className="lt-num">{timestamp(p.closesBy)} UTC</dd>
        </div>
        <div><dt>Strategy’s trailing rule</dt><dd>{book.trail}</dd></div>
      </dl>
      {/* A live trade's proof: both swaps and the wallet that signed them, on Solscan. */}
      {p.mode === "live" && (
        <div className="lt-detail-links">
          {p.buyTx && (
            <a className="lt-text-link" href={solscanTx(p.buyTx)} target="_blank" rel="noreferrer">
              Buy tx <ArrowUpRightIcon size={14} aria-hidden />
            </a>
          )}
          {p.sellTx && (
            <a className="lt-text-link" href={solscanTx(p.sellTx)} target="_blank" rel="noreferrer">
              Sell tx <ArrowUpRightIcon size={14} aria-hidden />
            </a>
          )}
          {p.wallet && (
            <a className="lt-text-link" href={solscanAccount(p.wallet)} target="_blank" rel="noreferrer">
              Wallet <span className="lt-num">{shortAddress(p.wallet)}</span> <ArrowUpRightIcon size={14} aria-hidden />
            </a>
          )}
        </div>
      )}
      <p className="lt-note">
        {p.mode === "live" ? <SolanaMark size={14} /> : <FlaskIcon size={15} aria-hidden />}
        {p.mode === "live"
          ? "Live swap on Solana"
          : live
            ? "Paper fill priced from a live Jupiter quote. No transaction was sent."
            : "Sample fill. No quote or transaction exists."}
      </p>
    </div>
  );
}
