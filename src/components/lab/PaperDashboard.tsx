"use client";

import Link from "next/link";
import Image from "next/image";
import {
  Suspense,
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { ChartLineUpIcon } from "@phosphor-icons/react/dist/csr/ChartLineUp";
import { FunnelIcon } from "@phosphor-icons/react/dist/csr/Funnel";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import {
  scorecard as scorecardOf,
  equityPoints as equityPointsOf,
  drawdown as drawdownOf,
  bookFor as bookIn,
  netPnl,
  stopPrice as stopPriceIn,
  closesAt as closesAtIn,
  usd,
  signedUsd,
  pct,
  price,
  compact,
  timestamp,
  type Book,
  type BookId,
  type Position,
  type ScreenToken,
} from "@/lib/lab/mock-data";
import { SCREEN_REASON_LABELS } from "@/lib/lab/api";
import { statusLine, useLabData, type LabData } from "@/lib/lab/source";
import "./paper-dashboard.css";

const LabDataContext = createContext<LabData | null>(null);
/** The dashboard's data (sample or live) with the fixture helpers bound to it. */
function useLab() {
  const data = useContext(LabDataContext)!;
  const { books, positions, since } = data;
  const end = data.asOf ?? since;
  return {
    ...data,
    live: data.status !== "sample",
    scorecard: (id?: BookId) => scorecardOf(id, positions, books),
    equityPoints: (id?: BookId) =>
      equityPointsOf(id, positions, books, since, end),
    drawdown: (id?: BookId) => drawdownOf(id, positions, books, since, end),
    bookFor: (id: BookId) => bookIn(id, books),
    stopPrice: (p: Position) => stopPriceIn(p, books),
    closesAt: (p: Position) => closesAtIn(p, books),
  };
}
const utcClock = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }).format(new Date(at));
const utcParts = (at: string) => {
  const d = new Date(at);
  return {
    day: String(d.getUTCDate()).padStart(2, "0"),
    month: new Intl.DateTimeFormat("en-GB", {
      month: "short",
      timeZone: "UTC",
    }).format(d),
    year: d.getUTCFullYear(),
  };
};
/** "01–07 Dec 2026" for a range inside one month. */
function dateRange(start: string, end: string) {
  const a = utcParts(start),
    b = utcParts(end);
  if (a.year !== b.year)
    return `${a.day} ${a.month} ${a.year}–${b.day} ${b.month} ${b.year}`;
  if (a.month !== b.month)
    return `${a.day} ${a.month}–${b.day} ${b.month} ${b.year}`;
  if (a.day !== b.day) return `${a.day}–${b.day} ${b.month} ${b.year}`;
  return `${b.day} ${b.month} ${b.year}`;
}
/** UTC midnights for the chart axis, about four of them. */
function dayTicks(start: number, end: number) {
  const day = 86400000;
  const step = Math.max(1, Math.ceil((end - start) / day / 4)) * day;
  const ticks: string[] = [];
  for (let t = Math.ceil(start / day) * day; t <= end; t += step)
    ticks.push(new Date(t).toISOString());
  return ticks.length ? ticks : [new Date(start).toISOString()];
}

export type LabView = "overview" | "books" | "positions" | "screener";
const navigation = [
  { href: "/", label: "Overview", view: "overview", icon: SquaresFourIcon },
  { href: "/books", label: "Books", view: "books", icon: BooksIcon },
  {
    href: "/positions",
    label: "Positions",
    view: "positions",
    icon: ChartLineUpIcon,
  },
  { href: "/screener", label: "Screener", view: "screener", icon: FunnelIcon },
];
const titles = {
  overview: [
    "The market, through your rules.",
    "Compare strategies. Follow positions. See what survives the costs.",
  ],
  books: [
    "A rule is only as good as its record.",
    "Two strategies and a control. The same screen, transparent costs.",
  ],
  positions: [
    "Every entry has an exit plan.",
    "Follow paper positions from the first fill to the final cost.",
  ],
  screener: [
    "A smaller universe. A clearer view.",
    "Inspect the checks behind each token’s eligibility.",
  ],
};
function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "positive" | "warning" | "negative";
}) {
  return <span className={`lab-badge ${tone}`}>{children}</span>;
}
function Change({
  value,
  percent = false,
}: {
  value: number;
  percent?: boolean;
}) {
  if (!Number.isFinite(value)) return <span className="lab-change">—</span>;
  return (
    <span className={`lab-change ${value < 0 ? "negative" : "positive"}`}>
      {percent ? pct(value) : signedUsd(value)}
    </span>
  );
}
function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
}) {
  return (
    <div className="lab-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
function SectionHead({
  title,
  note,
  action,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="lab-section-head">
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {action}
    </div>
  );
}
function Empty({ reset }: { reset: () => void }) {
  return (
    <div className="lab-empty" role="status">
      <FunnelIcon size={28} aria-hidden />
      <h3>No matches for these filters</h3>
      <p>Try another token or broaden your selection.</p>
      <button className="quiet-button" onClick={reset}>
        Clear filters
      </button>
    </div>
  );
}
function Notice({ title, text }: { title: string; text: string }) {
  return (
    <section className="lab-panel">
      <div className="lab-empty" role="alert">
        <WarningCircleIcon size={28} aria-hidden />
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </section>
  );
}
function TokenName({ symbol }: { symbol: string }) {
  const { names } = useLab();
  return (
    <span className="lab-token">
      <span
        className={`lab-token-mark token-${symbol.toLowerCase()}`}
        aria-hidden
      >
        {symbol.slice(0, 1)}
      </span>
      <span>
        <strong>{symbol}</strong>
        <small>{names[symbol]}</small>
      </span>
    </span>
  );
}
export function PaperDashboard({
  view,
  bookId,
}: {
  view: LabView;
  bookId?: BookId;
}) {
  const data = useLabData();
  const live = data.status !== "sample";
  const status = statusLine(data);
  const book = bookId && data.books.find((b) => b.id === bookId);
  const page = (
    <div className="lab">
      <a className="lab-skip" href="#lab-main">
        Skip to content
      </a>
      <header className="lab-header">
        <div className="lab-header-inner">
          <Link
            className="wordmark"
            href="/"
            aria-label="Long-Tail Lab overview"
          >
            <Image src="/brand/tokenedge.svg" width={25} height={25} alt="" />
            <span>Long-Tail Lab</span>
          </Link>
          <div className="lab-header-meta">
            <span className="lab-network">
              <span className="status-dot" />
              Solana
            </span>
            <Badge>
              <FlaskIcon size={15} aria-hidden />
              Paper workspace
            </Badge>
          </div>
        </div>
      </header>
      <div className="lab-layout">
        <aside className="lab-sidebar">
          <div className="lab-nav-label">WORKSPACE</div>
          <nav aria-label="Main navigation">
            {navigation.map(({ href, label, view: itemView, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={view === itemView ? "page" : undefined}
              >
                <Icon size={19} aria-hidden />
                {label}
                {itemView === "books" && (
                  <span className="lab-nav-count">03</span>
                )}
              </Link>
            ))}
          </nav>
          <div className="lab-sidebar-bottom">
            <div className="lab-sidebar-note">
              <FlaskIcon size={21} aria-hidden />
              <strong>A lab, before a trade.</strong>
              <p>Test the rule before putting money behind it.</p>
            </div>
            <Link href="/operations">
              Proteus operations <ArrowUpRightIcon size={16} aria-hidden />
            </Link>
          </div>
        </aside>
        <main id="lab-main" className="lab-main" tabIndex={-1}>
          {data.status === "error" ? (
            // The status line is hidden below 1200px; this banner is not.
            <div className="lab-demo" role="alert">
              <span>
                <WarningCircleIcon size={18} aria-hidden />
                <strong>Backend unreachable</strong>
                <span>
                  {data.asOf
                    ? `Showing data from ${utcClock(data.asOf)} UTC. Retrying every 30 seconds.`
                    : "Retrying every 30 seconds."}
                </span>
              </span>
              <span>PAPER · LIVE DATA</span>
            </div>
          ) : live ? (
            <div className="lab-demo">
              <span>
                <FlaskIcon size={18} aria-hidden />
                <strong>Live paper workspace</strong>
                <span>
                  Live market data and simulated fills. No wallet signs and no
                  trade is sent.
                </span>
              </span>
              <span>PAPER · LIVE DATA</span>
            </div>
          ) : (
            <div className="lab-demo">
              <span>
                <FlaskIcon size={18} aria-hidden />
                <strong>Interactive paper preview</strong>
                <span>
                  Fictional tokens and simulated results. No live quotes or
                  trades.
                </span>
              </span>
              <span>FIXED SAMPLE · 07 DEC 2026</span>
            </div>
          )}
          <div className="lab-page-heading">
            <div>
              <span className="lab-eyebrow">
                PAPER LAB / {bookId ? "BOOK DETAIL" : view.toUpperCase()}
              </span>
              <h1>{bookId ? bookIn(bookId).name : titles[view][0]}</h1>
              <p>{bookId ? bookIn(bookId).description : titles[view][1]}</p>
            </div>
            <div className="lab-asof">
              <span className={`status-dot ${status.tone}-dot`} />
              {status.label}
              {status.detail && (
                <>
                  <br />
                  <time dateTime={status.at}>{status.detail}</time>
                </>
              )}
            </div>
          </div>
          {data.status === "loading" ? (
            <div className="lab-loading" role="status">
              Loading live paper data…
            </div>
          ) : data.status === "error" && !data.asOf ? (
            <Notice
              title="Backend unreachable"
              text="Live paper data could not be loaded. The page retries every 30 seconds."
            />
          ) : (
            <Suspense
              fallback={
                <div className="lab-loading" role="status">
                  Opening paper workspace…
                </div>
              }
            >
              {view === "overview" && <Overview />}
              {view === "books" &&
                (!bookId ? (
                  <Books />
                ) : book ? (
                  <BookDetail book={book} />
                ) : (
                  <Notice
                    title="Book not found"
                    text="The backend does not list this book."
                  />
                ))}
              {view === "positions" && <Positions />}
              {view === "screener" && <Screener />}
            </Suspense>
          )}
          <footer className="lab-footer">
            <span>
              Data by CoinGecko API <span aria-hidden>↗</span>
              <small>
                {live
                  ? "Market data from CoinGecko, quotes from Jupiter."
                  : "Preview uses local fixtures; CoinGecko is not queried."}
              </small>
            </span>
            <span>
              Paper results are illustrative, not a performance claim.
              <br />
              All times UTC · USD · Spot long-only
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
  return <LabDataContext.Provider value={data}>{page}</LabDataContext.Provider>;
}
function Stats({ bookId }: { bookId?: BookId }) {
  const { scorecard, drawdown } = useLab();
  const s = scorecard(bookId);
  return (
    <div className="lab-metrics">
      <Metric
        label="Paper equity"
        value={usd(s.equity)}
        note={`${usd(s.pot, 0)} starting capital`}
      />
      <Metric
        label="Net PnL"
        value={<Change value={s.net} />}
        note={
          <>
            <Change value={(s.net / s.pot) * 100} percent /> · including open
            marks
          </>
        }
      />
      <Metric
        label="Closed-trade win rate"
        value={`${s.winRate.toFixed(0)}%`}
        note={`${s.closed.filter((p) => netPnl(p) > 0).length} wins / ${s.closed.length} closed trades`}
      />
      <Metric
        label="Sampled max drawdown"
        value={`−${drawdown(bookId).toFixed(2)}%`}
        note="At recorded equity points only"
      />
    </div>
  );
}
function Overview() {
  const { books, scorecard, regime: r, live, since, asOf } = useLab();
  const s = scorecard();
  const on = r.state === "RISK_ON";
  return (
    <>
      <Stats />
      <div className="lab-overview-grid">
        <section className="lab-panel">
          <SectionHead
            title="Paper equity"
            note={`${dateRange(since, asOf ?? since)} · all three books`}
            action={<Badge>{live ? "Paper" : "7-day sample"}</Badge>}
          />
          <EquityChart />
          <div className="lab-chart-foot">
            <span>
              <i className="lab-legend" />
              Equity after modeled fees
            </span>
            <span>
              Open positions marked at {live ? "last" : "sample"} price
            </span>
          </div>
        </section>
        <section className="lab-panel lab-regime">
          <SectionHead
            title="Market regime"
            action={
              <Badge tone={on ? "positive" : "warning"}>
                {on ? "Risk on" : "Risk off"}
              </Badge>
            }
          />
          <h3>
            {on
              ? "Conditions allow entries."
              : r.state
                ? "Strategy entries are paused."
                : "No regime reading yet."}
          </h3>
          <p>
            {!live
              ? "Sample SOL trend and breadth pass the regime filter."
              : on
                ? "SOL trend and breadth pass the regime filter."
                : r.state
                  ? "SOL trend or breadth fails the regime filter."
                  : "Strategy books treat a missing reading as risk off."}
          </p>
          <dl>
            <div>
              <dt>SOL / 3-day average</dt>
              <dd>
                {r.solPrice === null || r.sol3dAvg === null
                  ? "—"
                  : `${usd(r.solPrice)} / ${usd(r.sol3dAvg)}`}
              </dd>
            </div>
            <div>
              <dt>Eligible tokens up in 24h</dt>
              <dd>
                {r.breadthUp === null || r.breadthPct === null ? (
                  "—"
                ) : (
                  <>
                    {r.breadthUp} of {r.breadthCount}{" "}
                    <span>· {Number(r.breadthPct.toFixed(1))}%</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Entry price-impact cap</dt>
              <dd>
                {r.impactCapPct === null
                  ? "—"
                  : `${r.impactCapPct.toFixed(2)}%`}
              </dd>
            </div>
            <div>
              <dt>New-entry kill switch</dt>
              <dd>
                {r.killSwitch === null ? "—" : r.killSwitch ? "On" : "Off"}{" "}
                <span>· {live ? "backend setting" : "sample state"}</span>
              </dd>
            </div>
          </dl>
          <div className="lab-inline-note">
            <CheckCircleIcon size={17} aria-hidden />
            <span>
              Strategies use the regime filter. Trending Control bypasses it.
            </span>
          </div>
        </section>
      </div>
      <SectionHead
        title="Your strategy books"
        note="Same starting capital. Different rules. Every result stays visible."
        action={
          <Link className="lab-text-link" href="/books">
            Compare books <ArrowRightIcon size={16} aria-hidden />
          </Link>
        }
      />
      <div className="lab-book-grid">
        {books.map((b) => (
          <BookCard book={b} key={b.id} />
        ))}
      </div>
      <section className="lab-panel">
        <SectionHead
          title="Open positions"
          note={`${s.open.length} paper positions · ${usd(s.deployed, 0)} entry capital deployed`}
          action={
            <Link className="lab-text-link" href="/positions">
              View positions <ArrowRightIcon size={16} aria-hidden />
            </Link>
          }
        />
        <PositionTable rows={s.open} compactView />
      </section>
    </>
  );
}
function EquityChart({ bookId }: { bookId?: BookId }) {
  const { equityPoints, live } = useLab();
  const points = equityPoints(bookId);
  const min = Math.min(...points.map((p) => p.value)) - 30;
  const max = Math.max(...points.map((p) => p.value)) + 30;
  const start = Date.parse(points[0].at),
    end = Math.max(Date.parse(points[points.length - 1].at), start + 86400000);
  const x = (at: string) =>
    72 + ((Date.parse(at) - start) / (end - start)) * 650;
  const y = (value: number) => 20 + ((max - value) / (max - min)) * 170;
  const path = points
    .map((p, i) => `${i ? "L" : "M"}${x(p.at)},${y(p.value)}`)
    .join(" ");
  const id = `equity-fill-${bookId || "all"}`;
  return (
    <div className="lab-chart">
      <svg
        viewBox="0 0 750 240"
        role="img"
        aria-label={`${live ? "Paper" : "Sample paper"} equity at closed fills and the final open-position mark. Full values follow in an expandable table.`}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".14" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((i) => {
          const value = min + ((max - min) * i) / 3;
          return (
            <g key={i}>
              <line
                x1="72"
                x2="722"
                y1={y(value)}
                y2={y(value)}
                className="lab-grid-line"
              />
              <text x="60" y={y(value) + 4} textAnchor="end">
                {usd(value, 0)}
              </text>
            </g>
          );
        })}
        <path d={`${path} L722,200 L72,200 Z`} fill={`url(#${id})`} />
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {points.map((p, i) => (
          <circle
            key={i}
            cx={x(p.at)}
            cy={y(p.value)}
            r="3.5"
            fill="currentColor"
          >
            <title>{`${timestamp(p.at)} UTC: ${usd(p.value)}`}</title>
          </circle>
        ))}
        {dayTicks(start, end).map((at) => (
          <text key={at} x={x(at)} y="228" textAnchor="middle">
            {utcParts(at).month} {utcParts(at).day}
          </text>
        ))}
      </svg>
      <details className="lab-chart-data">
        <summary>View equity data</summary>
        <div className="lab-scroll">
          <table className="lab-table">
            <caption className="lab-sr-only">
              {live ? "Paper" : "Sample"} equity points
            </caption>
            <thead>
              <tr>
                <th scope="col">Time (UTC)</th>
                <th scope="col">Paper equity</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <td>{timestamp(p.at)}</td>
                  <td>{usd(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
function BookCard({ book }: { book: Book }) {
  const { scorecard } = useLab();
  const s = scorecard(book.id);
  return (
    <article className={`lab-book-card book-${book.id}`}>
      <div className="lab-book-top">
        <span className="lab-book-number">{book.number}</span>
        <Badge>{book.kind}</Badge>
      </div>
      <h3>
        <Link href={`/books/${book.id}`}>
          {book.name}
          <ArrowUpRightIcon size={18} aria-hidden />
        </Link>
      </h3>
      <p>{book.description}</p>
      <div className="lab-book-pnl">
        <span>Net PnL</span>
        <strong>
          <Change value={s.net} />
        </strong>
        <small>
          <Change value={(s.net / s.pot) * 100} percent /> of starting capital
        </small>
      </div>
      <dl className="lab-book-stats">
        <div>
          <dt>Win rate</dt>
          <dd>{s.winRate.toFixed(0)}%</dd>
        </div>
        <div>
          <dt>Closed</dt>
          <dd>{s.closed.length}</dd>
        </div>
        <div>
          <dt>Open</dt>
          <dd>
            {s.open.length} / {book.maxSlots}
          </dd>
        </div>
      </dl>
      <Link className="lab-card-link" href={`/books/${book.id}`}>
        Explore book <ArrowRightIcon size={17} aria-hidden />
      </Link>
    </article>
  );
}
function Books() {
  const { books, scorecard, drawdown, live } = useLab();
  return (
    <>
      <div className="lab-info-strip">
        <BooksIcon size={20} aria-hidden />
        {live ? (
          <span>
            <strong>Fixed recipes. A shared benchmark.</strong> All books start
            with {usd(books[0]?.pot ?? 0, 0)} of paper capital. Rules are
            read-only.
          </span>
        ) : (
          <span>
            <strong>Fixed recipes. A shared benchmark.</strong> All books start
            with $5,000 in this sample. Rules are read-only in the paper
            preview.
          </span>
        )}
      </div>
      <div className="lab-book-grid">
        {books.map((b) => (
          <BookCard key={b.id} book={b} />
        ))}
      </div>
      <section className="lab-panel">
        <SectionHead
          title="Side by side"
          note="Net results include modeled fill costs and open-position marks."
        />
        <div className="lab-scroll">
          <table className="lab-table lab-comparison">
            <caption className="lab-sr-only">Strategy comparison</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                {books.map((b) => (
                  <th scope="col" key={b.id}>
                    <Link href={`/books/${b.id}`}>{b.name}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                {
                  label: "Paper equity",
                  values: books.map((b) => usd(scorecard(b.id).equity)),
                },
                {
                  label: "Realized PnL",
                  values: books.map((b) => (
                    <Change key={b.id} value={scorecard(b.id).realized} />
                  )),
                },
                {
                  label: "Unrealized PnL¹",
                  values: books.map((b) => (
                    <Change key={b.id} value={scorecard(b.id).unrealized} />
                  )),
                },
                {
                  label: "Sampled max drawdown",
                  values: books.map((b) => `−${drawdown(b.id).toFixed(2)}%`),
                },
                {
                  label: "Modeled fees",
                  values: books.map((b) => usd(scorecard(b.id).fees)),
                },
                {
                  label: "Initial stop",
                  values: books.map((b) => `−${b.stopPct}%`),
                },
                { label: "Trailing stop", values: books.map((b) => b.trail) },
                {
                  label: "Maximum holding time",
                  values: books.map((b) => `${b.holdDays} days`),
                },
                {
                  label: "Regime filter",
                  values: books.map((b) =>
                    b.id === "trending-control"
                      ? "Bypassed (control)"
                      : "Risk on only",
                  ),
                },
              ].map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {row.values.map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {live ? (
          <p className="lab-panel-note">
            ¹ Open marks subtract entry fees only; exit costs are not yet
            incurred. Price impact is embedded in quoted fill prices. Drawdown
            uses equity at closed trades, not a continuous mark-to-market
            series.
          </p>
        ) : (
          <p className="lab-panel-note">
            ¹ Open marks subtract entry fees only; exit costs are not yet
            incurred. Price impact is embedded in fixture fill prices. Drawdown
            uses sparse sample equity points, not a continuous mark-to-market
            series.
          </p>
        )}
      </section>
    </>
  );
}
function BookDetail({ book }: { book: Book }) {
  const { scorecard, positions, regime, live, since, asOf } = useLab();
  const s = scorecard(book.id),
    benchmark = scorecard("trending-control");
  return (
    <>
      <Link className="lab-back" href="/books">
        <ArrowLeftIcon size={17} aria-hidden />
        All books
      </Link>
      <Stats bookId={book.id} />
      <div className="lab-overview-grid">
        <section className="lab-panel">
          <SectionHead
            title="Book equity"
            note={`${dateRange(since, asOf ?? since)} · ${live ? "paper fills and latest mark" : "sample fills and final mark"}`}
            action={<Badge>Paper</Badge>}
          />
          <EquityChart bookId={book.id} />
          <div className="lab-chart-foot">
            <span>
              Net return <Change value={(s.net / s.pot) * 100} percent />
            </span>
            <span>
              Trending Control{" "}
              <Change value={(benchmark.net / benchmark.pot) * 100} percent />
            </span>
          </div>
        </section>
        <section className="lab-panel lab-recipe">
          <SectionHead title="The recipe" action={<Badge>{book.kind}</Badge>} />
          <h3>Entry</h3>
          <p>{book.entry}</p>
          <h3>Exit</h3>
          <p>{book.exit}</p>
          <div className="lab-inline-note">
            <FlaskIcon size={18} aria-hidden />
            <span>
              {live ? "Paper" : "Sample"} results do not establish a strategy’s
              edge.
            </span>
          </div>
        </section>
      </div>
      <section className="lab-panel">
        <SectionHead
          title="Risk envelope"
          note="Read-only paper configuration"
        />
        <div className="lab-risk-grid">
          <Metric
            label="Risk per trade"
            value={usd(book.risk, 0)}
            note="Target loss at the initial stop"
          />
          <Metric
            label="Capital deployed"
            value={usd(s.deployed, 0)}
            note={`Of ${usd(book.pot, 0)} capital cap`}
          />
          <Metric
            label="Open slots"
            value={`${s.open.length} / ${book.maxSlots}`}
            note={`${regime.impactCapPct ?? "—"}% entry price-impact cap`}
          />
          <Metric
            label="Daily loss brake"
            value={`−${usd(book.dailyBrake, 0)}`}
            note="Blocks new entries for the UTC day"
          />
        </div>
      </section>
      <section className="lab-panel">
        <SectionHead
          title="Book positions"
          note="Expand a position to inspect its fill and exit plan."
          action={
            <Link className="lab-text-link" href={`/positions?book=${book.id}`}>
              Filter in positions <ArrowRightIcon size={16} aria-hidden />
            </Link>
          }
        />
        <PositionTable rows={positions.filter((p) => p.bookId === book.id)} />
      </section>
    </>
  );
}
function useFilters() {
  const params = useSearchParams(),
    router = useRouter(),
    pathname = usePathname();
  return {
    params,
    set: (key: string, value: string) => {
      const next = new URLSearchParams(params.toString());
      if (value && value !== "all") next.set(key, value);
      else next.delete(key);
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, {
        scroll: false,
      });
    },
    reset: () => router.replace(pathname, { scroll: false }),
  };
}
function BookSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { books } = useLab();
  return (
    <label className="lab-select-label">
      Book
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="all">All books</option>
        {books.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function Search({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="lab-search">
      <MagnifyingGlassIcon size={18} aria-hidden />
      <span className="lab-sr-only">Search tokens</span>
      <input
        type="search"
        placeholder="Search tokens…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function Positions() {
  const { books, positions, names, live } = useLab();
  const { params, set, reset } = useFilters();
  const status = params.get("status") === "closed" ? "closed" : "open";
  const book = books.some((b) => b.id === params.get("book"))
    ? params.get("book")!
    : "all";
  const q = params.get("q") || "";
  const rows = positions.filter(
    (p) =>
      Boolean(p.closedAt) === (status === "closed") &&
      (book === "all" || p.bookId === book) &&
      `${p.symbol} ${names[p.symbol]}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <div className="lab-filterbar">
        <div className="lab-segment" aria-label="Position status">
          {["open", "closed"].map((s) => (
            <button
              key={s}
              aria-pressed={status === s}
              onClick={() => set("status", s)}
            >
              {s === "open" ? "Open positions" : "Trade history"}
              <span>
                {
                  positions.filter(
                    (p) => Boolean(p.closedAt) === (s === "closed"),
                  ).length
                }
              </span>
            </button>
          ))}
        </div>
        <BookSelect value={book} onChange={(v) => set("book", v)} />
        <Search value={q} onChange={(v) => set("q", v)} />
      </div>
      <div className="lab-mini-summary" aria-live="polite">
        <span>
          <strong>{rows.length}</strong>{" "}
          {status === "open" ? "open positions" : "closed trades"}
        </span>
        <span>
          {status === "open" ? "Unrealized" : "Realized"} PnL{" "}
          <Change value={rows.reduce((n, p) => n + netPnl(p), 0)} />
        </span>
        <span>
          Modeled {status === "open" ? "entry" : "round-trip"} fees{" "}
          <strong>{usd(rows.reduce((n, p) => n + p.fees, 0))}</strong>
        </span>
      </div>
      <section className="lab-panel">
        <SectionHead
          title={status === "open" ? "On the book" : "The complete record"}
          note={
            status === "open"
              ? "Entry plans stay visible. Expand a row for modeled fill details."
              : "Wins, losses, and the reason each position closed."
          }
          action={<Badge>Paper only</Badge>}
        />
        {rows.length ? <PositionTable rows={rows} /> : <Empty reset={reset} />}
      </section>
      <div className="lab-info-strip">
        <WarningCircleIcon size={20} aria-hidden />
        {live ? (
          <span>
            Paper fills use live Jupiter quotes. No wallet signs and no
            transaction is sent. Open PnL excludes future exit fees.
          </span>
        ) : (
          <span>
            These positions are fixtures. No Jupiter quotes, wallet signatures,
            or on-chain fills are involved. Open PnL excludes future exit fees.
          </span>
        )}
      </div>
    </>
  );
}
function PositionTable({
  rows,
  compactView = false,
}: {
  rows: Position[];
  compactView?: boolean;
}) {
  const { bookFor, stopPrice, closesAt, live } = useLab();
  return (
    <div className="lab-scroll">
      <table className="lab-table lab-positions-table">
        <caption className="lab-sr-only">
          Paper positions and fill details
        </caption>
        <thead>
          <tr>
            <th scope="col">Token / book</th>
            <th scope="col">
              Entry → {rows.every((p) => p.closedAt) ? "exit" : "mark / exit"}
            </th>
            <th scope="col">Entry capital</th>
            <th scope="col">Net PnL</th>
            <th scope="col">
              {compactView ? "Initial stop" : "Status / exit"}
            </th>
            <th scope="col">Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>
                <TokenName symbol={p.symbol} />
                <Link className="lab-row-book" href={`/books/${p.bookId}`}>
                  {bookFor(p.bookId).name}
                </Link>
              </td>
              <td className="lab-numeric">
                {price(p.entry)}
                <small>→ {price(p.mark)}</small>
              </td>
              <td className="lab-numeric">
                {usd(p.cost)}
                <small>
                  {(p.cost / p.entry).toLocaleString("en-US", {
                    maximumFractionDigits: 2,
                  })}{" "}
                  {p.symbol}
                </small>
              </td>
              <td className="lab-numeric">
                <Change value={netPnl(p)} />
                <small>
                  <Change value={(netPnl(p) / p.cost) * 100} percent />
                </small>
              </td>
              <td>
                {compactView ? (
                  <span className="lab-numeric">{price(stopPrice(p))}</span>
                ) : (
                  <>
                    <Badge tone={p.closedAt ? "neutral" : "positive"}>
                      {p.closedAt ? "Closed" : "Open"}
                    </Badge>
                    <small>
                      {p.exitReason || `Stop ${price(stopPrice(p))}`}
                    </small>
                  </>
                )}
              </td>
              <td>
                <details className="lab-position-detail">
                  <summary aria-label={`Inspect ${p.id} ${p.symbol}`}>
                    Inspect <ArrowUpRightIcon size={15} aria-hidden />
                  </summary>
                  <div className="lab-fill-detail">
                    <strong>{p.id} · Paper fill</strong>
                    <dl>
                      <div>
                        <dt>Opened (UTC)</dt>
                        <dd>{timestamp(p.openedAt)}</dd>
                      </div>
                      <div>
                        <dt>
                          {p.closedAt ? "Closed (UTC)" : "Time limit (UTC)"}
                        </dt>
                        <dd>{timestamp(p.closedAt || closesAt(p))}</dd>
                      </div>
                      <div>
                        <dt>Initial stop</dt>
                        <dd>{price(stopPrice(p))}</dd>
                      </div>
                      <div>
                        <dt>Trailing rule</dt>
                        <dd>{bookFor(p.bookId).trail}</dd>
                      </div>
                      <div>
                        <dt>Highest price</dt>
                        <dd>{price(p.high)}</dd>
                      </div>
                      <div>
                        <dt>Modeled entry impact</dt>
                        <dd>{p.impact.toFixed(2)}%</dd>
                      </div>
                      <div>
                        <dt>{p.closedAt ? "Round-trip fees" : "Entry fee"}</dt>
                        <dd>{usd(p.fees)}</dd>
                      </div>
                    </dl>
                    {live ? (
                      <p>
                        {p.closedAt ? `Exit: ${p.exitReason}. ` : ""}
                        Paper fill priced from a Jupiter quote, including price
                        impact. No transaction exists.
                      </p>
                    ) : (
                      <p>
                        {p.closedAt
                          ? `Exit: ${p.exitReason}.`
                          : "Trailing threshold has not been reached."}{" "}
                        Fixture fill price includes modeled impact. No
                        transaction exists.
                      </p>
                    )}
                  </div>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Screener() {
  const { tokens, live, screenAt } = useLab();
  const { params, set, reset } = useFilters();
  const passed = tokens.filter((t) => !t.reasons.length).length;
  const result = ["passed", "rejected"].includes(params.get("result") || "")
    ? params.get("result")!
    : "all";
  const q = params.get("q") || "";
  const selected = tokens.find((t) => t.symbol === params.get("token"));
  const rows = tokens.filter(
    (t) =>
      (result === "all" ||
        (result === "passed" ? !t.reasons.length : !!t.reasons.length)) &&
      `${t.symbol} ${t.name}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <div className="lab-screen-stats">
        <Metric
          label={live ? "Screened universe" : "Sample universe"}
          value={String(tokens.length)}
          note={
            live ? "Tokens in the latest screen" : "Fictional Solana tokens"
          }
        />
        <Metric
          label="Passed screen"
          value={String(passed)}
          note="Eligible for strategy evaluation"
        />
        <Metric
          label="Rejected"
          value={String(tokens.length - passed)}
          note="At least one failed check"
        />
        <Metric
          label="Screen thresholds"
          value="6 checks"
          note="All must pass for eligibility"
        />
      </div>
      <div className="lab-filterbar">
        <div className="lab-segment" aria-label="Screen result">
          {["all", "passed", "rejected"].map((s) => (
            <button
              key={s}
              aria-pressed={result === s}
              onClick={() => set("result", s)}
            >
              {s === "all"
                ? "All tokens"
                : s === "passed"
                  ? "Passed"
                  : "Rejected"}
              <span>
                {s === "all"
                  ? tokens.length
                  : s === "passed"
                    ? passed
                    : tokens.length - passed}
              </span>
            </button>
          ))}
        </div>
        <Search value={q} onChange={(v) => set("q", v)} />
      </div>
      <section className="lab-panel">
        <SectionHead
          title="The screened universe"
          note={`${rows.length} matches · ${!live ? "sample screen at 08:30 UTC" : screenAt ? `screen at ${utcClock(screenAt)} UTC` : "no screen run yet"}`}
          action={<Badge>{live ? "Latest run" : "Fixed sample"}</Badge>}
        />
        {rows.length ? (
          <div className="lab-scroll">
            <table className="lab-table lab-screen-table">
              <caption className="lab-sr-only">
                Token eligibility and screening reasons
              </caption>
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col">Price / 24h</th>
                  <th scope="col">Liquidity</th>
                  <th scope="col">24h volume</th>
                  <th scope="col">Pool age</th>
                  <th scope="col">Screen result</th>
                  <th scope="col">Checks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t, i) => (
                  <tr key={`${t.symbol}-${i}`}>
                    <td>
                      <TokenName symbol={t.symbol} />
                    </td>
                    <td className="lab-numeric">
                      {price(t.price)}
                      <small>
                        <Change value={t.change} percent />
                      </small>
                    </td>
                    <td className="lab-numeric">{compact(t.liquidity)}</td>
                    <td className="lab-numeric">{compact(t.volume)}</td>
                    <td>{t.age} days</td>
                    <td>
                      <Badge tone={t.reasons.length ? "negative" : "positive"}>
                        {t.reasons.length ? (
                          <WarningCircleIcon size={15} aria-hidden />
                        ) : (
                          <CheckCircleIcon size={15} aria-hidden />
                        )}
                        {t.reasons.length ? "Rejected" : "Passed"}
                      </Badge>
                      <small>
                        {t.reasons.join(" · ") || "All 6 checks passed"}
                      </small>
                    </td>
                    <td>
                      <button
                        className="lab-text-button"
                        onClick={() => set("token", t.symbol)}
                        id={`screen-${t.symbol}`}
                        aria-label={`View ${t.symbol} checks`}
                      >
                        View <ArrowUpRightIcon size={15} aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty reset={reset} />
        )}
      </section>
      {selected && (
        <TokenChecks
          token={selected}
          close={() => {
            set("token", "");
            document.getElementById(`screen-${selected.symbol}`)?.focus();
          }}
        />
      )}
      <section className="lab-panel lab-thresholds">
        <SectionHead
          title="What makes a token eligible?"
          note="Passing a screen is an eligibility check, not a guarantee of safety or sellability."
        />
        <div>
          {[
            "Liquidity ≥ $100,000",
            "24h volume ≥ $50,000",
            "Pool age ≥ 3 days",
            "Mint authority revoked",
            "Freeze authority revoked",
            "Reference / pool price gap ≤ 2%",
          ].map((s, i) => (
            <span key={s}>
              <span className="lab-check-number">0{i + 1}</span>
              {s}
            </span>
          ))}
        </div>
        <p className="lab-panel-note">
          Calm Rise additionally needs 14 days of candles. Historical candle
          coverage and strategy-specific entry conditions are evaluated
          separately.
        </p>
      </section>
    </>
  );
}
function TokenChecks({
  token: t,
  close,
}: {
  token: ScreenToken;
  close: () => void;
}) {
  const { live } = useLab();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, [t.symbol]);
  const unchecked = t.reasons.includes(SCREEN_REASON_LABELS.AUTHORITY_UNKNOWN);
  const authority = (revoked: boolean) =>
    revoked ? "Revoked" : unchecked ? "Unchecked" : "Active";
  const checks = [
    {
      label: "Pool liquidity",
      value: usd(t.liquidity, 0),
      rule: "At least $100,000",
      pass: t.liquidity >= 100000,
    },
    {
      label: "24h volume",
      value: usd(t.volume, 0),
      rule: "At least $50,000",
      pass: t.volume >= 50000,
    },
    {
      label: "Pool age",
      value: `${t.age} days`,
      rule: "At least 3 days",
      pass: t.age >= 3,
    },
    {
      label: "Mint authority",
      value: authority(t.mintRevoked),
      rule: "Must be revoked",
      pass: t.mintRevoked,
    },
    {
      label: "Freeze authority",
      value: authority(t.freezeRevoked),
      rule: "Must be revoked",
      pass: t.freezeRevoked,
    },
    {
      label: "Price gap",
      // The live screener reports the gap only as a reason code.
      value: Number.isFinite(t.gap) ? `${t.gap.toFixed(1)}%` : "—",
      rule: "No more than 2%",
      pass: Number.isFinite(t.gap)
        ? t.gap <= 2
        : !t.reasons.includes(SCREEN_REASON_LABELS.PRICE_GAP) &&
          !t.reasons.includes(SCREEN_REASON_LABELS.NO_PRICE),
    },
  ];
  return (
    <section
      className="lab-panel lab-token-checks"
      ref={panel}
      tabIndex={-1}
      aria-label={`${t.symbol} screening checks`}
    >
      <SectionHead
        title={`${t.symbol} · screening checks`}
        note={
          live
            ? "From the latest screen run."
            : "Sample checks only. This is a fictional token."
        }
        action={
          <button className="quiet-button" onClick={close}>
            Close checks
          </button>
        }
      />
      <div className="lab-check-grid">
        {checks.map((c) => (
          <div key={c.label}>
            <span>{c.label}</span>
            <strong>{c.value}</strong>
            <small>{c.rule}</small>
            <Badge tone={c.pass ? "positive" : "negative"}>
              {c.pass ? "Passed" : "Failed"}
            </Badge>
          </div>
        ))}
      </div>
    </section>
  );
}
