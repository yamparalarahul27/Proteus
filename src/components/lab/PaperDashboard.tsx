"use client";

import Link from "next/link";
import Image from "next/image";
import {
  createContext,
  Suspense,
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
  scorecard,
  equityPoints,
  drawdown,
  netPnl,
  stopPrice,
  closesAt,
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
import type { LabBook, LabPosition, LabToken } from "@/lib/lab/api";
import { useLabData, type LabData } from "@/lib/lab/source";
import "./paper-dashboard.css";

export type LabView = "overview" | "books" | "positions" | "screener";
const LabContext = createContext<LabData | null>(null);
function useLabView() {
  const data = useContext(LabContext);
  if (!data) throw new Error("Lab view requires dashboard data");
  return data;
}
const utcTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const utcDay = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});
const returnPct = (pnl: number, capital: number) =>
  capital ? (pnl / capital) * 100 : 0;
const tokenKey = (token: LabToken) => token.mint ?? token.symbol;
const tokenPassed = (token: LabToken) => token.passed ?? !token.reasons.length;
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
function TokenName({ symbol }: { symbol: string }) {
  const { tokens, positions } = useLabView();
  const name =
    tokens.find((t) => t.symbol === symbol)?.name ??
    positions.find((p) => p.symbol === symbol)?.tokenName;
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
        {name && <small>{name}</small>}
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
  const { status, asOf, books } = data;
  const sample = status === "sample";
  const book = bookId && books.find((book) => book.id === bookId);
  const statusLine =
    status === "error"
      ? "Backend unreachable"
      : status === "loading"
        ? "Loading live data…"
        : sample
          ? "Sample data"
          : `Live · updated ${utcTime.format(new Date(asOf!))} UTC`;
  return (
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
                  <span className="lab-nav-count">
                    {String(books.length).padStart(2, "0")}
                  </span>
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
          <div className="lab-demo">
            <span>
              <FlaskIcon size={18} aria-hidden />
              <strong>
                {sample ? "Interactive paper preview" : "Paper workspace"}
              </strong>
              <span>
                {sample
                  ? "Fictional tokens and simulated results. No live quotes or trades."
                  : "Simulated trades using live market data."}
              </span>
            </span>
            <span>
              {sample ? "FIXED SAMPLE · 07 DEC 2026" : "PAPER TRADING"}
            </span>
          </div>
          <div className="lab-page-heading">
            <div>
              <span className="lab-eyebrow">
                PAPER LAB / {bookId ? "BOOK DETAIL" : view.toUpperCase()}
              </span>
              <h1>{book ? book.name : titles[view][0]}</h1>
              <p>{book ? book.description : titles[view][1]}</p>
            </div>
            <div className="lab-asof" role="status">
              <span className="status-dot pending-dot" />
              {statusLine}
              {sample && asOf && (
                <time dateTime={asOf}>07 Dec 2026 · 08:30 UTC</time>
              )}
            </div>
          </div>
          <Suspense
            fallback={
              <div className="lab-loading" role="status">
                Opening paper workspace…
              </div>
            }
          >
            {status === "loading" && (
              <div className="lab-loading" role="status">
                Opening paper workspace…
              </div>
            )}
            {asOf && (
              <LabContext.Provider value={data}>
                {view === "overview" && <Overview />}
                {view === "books" &&
                  (bookId ? (
                    book ? (
                      <BookDetail book={book} />
                    ) : (
                      <p>This book is unavailable.</p>
                    )
                  ) : (
                    <Books />
                  ))}
                {view === "positions" && <Positions />}
                {view === "screener" && <Screener />}
              </LabContext.Provider>
            )}
          </Suspense>
          <footer className="lab-footer">
            <span>
              Data by CoinGecko API <span aria-hidden>↗</span>
              <small>
                {sample
                  ? "Preview uses local fixtures; CoinGecko is not queried."
                  : "Market data from CoinGecko, quotes from Jupiter."}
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
}
function Stats({ bookId }: { bookId?: BookId }) {
  const { books, positions, asOf } = useLabView();
  const s = scorecard(bookId, books, positions);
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
            <Change value={returnPct(s.net, s.pot)} percent /> · including open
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
        value={`−${drawdown(bookId, books, positions, asOf ?? undefined).toFixed(2)}%`}
        note="At recorded equity points only"
      />
    </div>
  );
}
function Overview() {
  const { books, positions, status, regime, killSwitch } = useLabView();
  const sample = status === "sample";
  const s = scorecard(undefined, books, positions);
  const riskOn = regime?.state === "RISK_ON";
  const cap = books[0]?.impactCapPct;
  return (
    <>
      <Stats />
      <div className="lab-overview-grid">
        <section className="lab-panel">
          <SectionHead
            title="Paper equity"
            note={
              sample
                ? "01–07 Dec 2026 · all three books"
                : "Closed fills and latest open-position marks"
            }
            action={<Badge>{sample ? "7-day sample" : "Paper"}</Badge>}
          />
          <EquityChart />
          <div className="lab-chart-foot">
            <span>
              <i className="lab-legend" />
              Equity after modeled fees
            </span>
            <span>
              {sample
                ? "Open positions marked at sample price"
                : "Open positions marked at latest price"}
            </span>
          </div>
        </section>
        <section className="lab-panel lab-regime">
          <SectionHead
            title="Market regime"
            action={
              <Badge
                tone={regime ? (riskOn ? "positive" : "warning") : "neutral"}
              >
                {regime ? (riskOn ? "Risk on" : "Risk off") : "Awaiting data"}
              </Badge>
            }
          />
          <h3>
            {regime
              ? riskOn
                ? "Conditions allow entries."
                : "Conditions pause strategy entries."
              : "Waiting for a regime snapshot."}
          </h3>
          {sample && (
            <p>Sample SOL trend and breadth pass the regime filter.</p>
          )}
          <dl>
            <div>
              <dt>SOL / 3-day average</dt>
              <dd>
                {regime
                  ? `${usd(regime.solPrice)} / ${usd(regime.solAverage)}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Eligible tokens up in 24h</dt>
              <dd>
                {regime ? (
                  <>
                    {Math.round(
                      (regime.breadthPct * regime.breadthCount) / 100,
                    )}{" "}
                    of {regime.breadthCount}{" "}
                    <span>· {Number(regime.breadthPct.toFixed(2))}%</span>
                  </>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Entry price-impact cap</dt>
              <dd>
                {sample
                  ? "1.00%"
                  : cap === undefined
                    ? "—"
                    : `${cap.toFixed(2)}%`}
              </dd>
            </div>
            <div>
              <dt>New-entry kill switch</dt>
              <dd>
                {killSwitch === null ? "—" : killSwitch ? "On" : "Off"}{" "}
                {sample && <span>· sample state</span>}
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
      <Proofs />
      <SectionHead
        title="Your strategy books"
        note={
          sample
            ? "Same starting capital. Different rules. Every result stays visible."
            : "Compare paper results across the strategy books."
        }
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
function Proofs() {
  const { proofs } = useLabView();
  if (!proofs.length) return null;
  return (
    <section className="lab-panel lab-proofs">
      <SectionHead title="Daily proofs" />
      <div className="lab-scroll">
        <table className="lab-table">
          <thead>
            <tr>
              <th scope="col">Day (UTC)</th>
              <th scope="col">SHA-256</th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {proofs.map(({ day, shortHash, solscanUrl }) => (
              <tr key={day}>
                <td>
                  <time dateTime={day}>{day}</time>
                </td>
                <td>
                  <code>{shortHash}</code>
                </td>
                <td>
                  {solscanUrl ? (
                    <a href={solscanUrl} className="lab-text-link">
                      View on Solscan
                    </a>
                  ) : (
                    "pending"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function EquityChart({ bookId }: { bookId?: BookId }) {
  const { books, positions, asOf, status } = useLabView();
  const sample = status === "sample";
  const points = equityPoints(bookId, books, positions, asOf ?? undefined);
  const min = Math.min(...points.map((p) => p.value)) - 30;
  const max = Math.max(...points.map((p) => p.value)) + 30;
  const start = Date.parse(points[0].at),
    end = Date.parse(points[points.length - 1].at);
  const ticks = sample
    ? [1, 3, 5, 7].map((day) => ({
        at: `2026-12-0${day}T00:00:00Z`,
        label: `Dec 0${day}`,
      }))
    : (end - start < 3 * 86_400_000 ? [0, 1] : [0, 1 / 3, 2 / 3, 1]).map(
        (fraction) => {
          const at = new Date(start + fraction * (end - start)).toISOString();
          return {
            at,
            label:
              end - start < 86_400_000
                ? utcTime.format(new Date(at))
                : utcDay.format(new Date(at)),
          };
        },
      );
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
        aria-label="Paper equity at closed fills and the final open-position mark. Full values follow in an expandable table."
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
        {ticks.map(({ at, label }) => (
          <text key={at} x={x(at)} y="228" textAnchor="middle">
            {label}
          </text>
        ))}
      </svg>
      <details className="lab-chart-data">
        <summary>View equity data</summary>
        <div className="lab-scroll">
          <table className="lab-table">
            <caption className="lab-sr-only">Paper equity points</caption>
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
  const { books, positions } = useLabView();
  const s = scorecard(book.id, books, positions);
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
          <Change value={returnPct(s.net, s.pot)} percent /> of starting capital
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
  const { books, positions, status, asOf } = useLabView();
  const sample = status === "sample";
  const stats = books.map((b) => ({
    id: b.id,
    ...scorecard(b.id, books, positions),
  }));
  return (
    <>
      <div className="lab-info-strip">
        <BooksIcon size={20} aria-hidden />
        <span>
          <strong>Fixed recipes. A shared benchmark.</strong>{" "}
          {sample
            ? "All books start with $5,000 in this sample. Rules are read-only in the paper preview."
            : "Paper rules and risk settings are read-only."}
        </span>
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
                  values: stats.map((b) => usd(b.equity)),
                },
                {
                  label: "Realized PnL",
                  values: stats.map((b) => (
                    <Change key={b.id} value={b.realized} />
                  )),
                },
                {
                  label: "Unrealized PnL¹",
                  values: stats.map((b) => (
                    <Change key={b.id} value={b.unrealized} />
                  )),
                },
                {
                  label: "Sampled max drawdown",
                  values: books.map(
                    (b) =>
                      `−${drawdown(b.id, books, positions, asOf ?? undefined).toFixed(2)}%`,
                  ),
                },
                {
                  label: "Modeled fees",
                  values: stats.map((b) => usd(b.fees)),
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
                    (b.recipe ?? b.id) === "trending-control"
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
        <p className="lab-panel-note">
          ¹ Open marks subtract entry fees only; exit costs are not yet
          incurred.{" "}
          {sample
            ? "Price impact is embedded in fixture fill prices. Drawdown uses sparse sample equity points, not a continuous mark-to-market series."
            : "Fill prices include modeled impact. Drawdown uses recorded fills and the latest open-position marks."}
        </p>
      </section>
    </>
  );
}
function BookDetail({ book }: { book: Book }) {
  const { books, positions, status } = useLabView();
  const sample = status === "sample";
  const { impactCapPct }: LabBook = book;
  const s = scorecard(book.id, books, positions);
  const benchmark = scorecard("trending-control", books, positions);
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
            note={
              sample
                ? "01–07 Dec 2026 · sample fills and final mark"
                : "Closed fills and latest open-position marks"
            }
            action={<Badge>Paper</Badge>}
          />
          <EquityChart bookId={book.id} />
          <div className="lab-chart-foot">
            <span>
              Net return <Change value={returnPct(s.net, s.pot)} percent />
            </span>
            <span>
              Trending Control{" "}
              {benchmark.pot ? (
                <Change
                  value={returnPct(benchmark.net, benchmark.pot)}
                  percent
                />
              ) : (
                "—"
              )}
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
              {sample
                ? "Sample results do not establish a strategy’s edge."
                : "Results reflect simulated fills and fees."}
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
            note={
              sample
                ? "1% entry price-impact cap"
                : `${impactCapPct}% entry price-impact cap`
            }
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
  const { books } = useLabView();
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
  const { books, positions, tokens, status: sourceStatus } = useLabView();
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
      `${p.symbol} ${p.tokenName ?? tokens.find((t) => t.symbol === p.symbol)?.name ?? ""}`
        .toLowerCase()
        .includes(q.toLowerCase()),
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
        <span>
          {sourceStatus === "sample"
            ? "These positions are fixtures. No Jupiter quotes, wallet signatures, or on-chain fills are involved."
            : "Paper fills use Jupiter quotes to model price impact and fees."}{" "}
          Open PnL excludes future exit fees.
        </span>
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
  const { books, status } = useLabView();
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
          {rows.map((p: LabPosition) => {
            const book = books.find((b) => b.id === p.bookId);
            const stop = p.initialStop ?? stopPrice(p, books);
            return (
              <tr key={p.id}>
                <td>
                  <TokenName symbol={p.symbol} />
                  <Link className="lab-row-book" href={`/books/${p.bookId}`}>
                    {book?.name ?? p.bookId}
                  </Link>
                </td>
                <td className="lab-numeric">
                  {price(p.entry)}
                  <small>→ {price(p.mark)}</small>
                </td>
                <td className="lab-numeric">
                  {usd(p.cost)}
                  <small>
                    {(p.quantity ?? p.cost / p.entry).toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    {p.symbol}
                  </small>
                </td>
                <td className="lab-numeric">
                  <Change value={netPnl(p)} />
                  <small>
                    <Change value={returnPct(netPnl(p), p.cost)} percent />
                  </small>
                </td>
                <td>
                  {compactView ? (
                    <span className="lab-numeric">{price(stop)}</span>
                  ) : (
                    <>
                      <Badge tone={p.closedAt ? "neutral" : "positive"}>
                        {p.closedAt ? "Closed" : "Open"}
                      </Badge>
                      <small>{p.exitReason || `Stop ${price(stop)}`}</small>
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
                          <dd>
                            {timestamp(
                              p.closedAt ?? p.closesBy ?? closesAt(p, books),
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Initial stop</dt>
                          <dd>{price(stop)}</dd>
                        </div>
                        <div>
                          <dt>Trailing rule</dt>
                          <dd>{book?.trail ?? "—"}</dd>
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
                          <dt>
                            {p.closedAt ? "Round-trip fees" : "Entry fee"}
                          </dt>
                          <dd>{usd(p.fees)}</dd>
                        </div>
                      </dl>
                      <p>
                        {p.closedAt
                          ? p.exitReason && `Exit: ${p.exitReason}.`
                          : p.trailArmed
                            ? "Trailing stop is armed."
                            : "Trailing threshold has not been reached."}{" "}
                        {status === "sample"
                          ? "Fixture fill price includes modeled impact. No transaction exists."
                          : "Paper fill price includes modeled impact."}
                      </p>
                    </div>
                  </details>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
function Screener() {
  const { tokens, status, screenAt } = useLabView();
  const sample = status === "sample";
  const { params, set, reset } = useFilters();
  const result = ["passed", "rejected"].includes(params.get("result") || "")
    ? params.get("result")!
    : "all";
  const q = params.get("q") || "";
  const query = q.toLowerCase();
  const selected = tokens.find((t) => tokenKey(t) === params.get("token"));
  const passed = tokens.filter(tokenPassed).length;
  const rejected = tokens.length - passed;
  const rows = tokens.filter(
    (t) =>
      (result === "all" ||
        (result === "passed" ? tokenPassed(t) : !tokenPassed(t))) &&
      `${t.symbol} ${t.name}`.toLowerCase().includes(query),
  );
  const rowLimit = 200;
  const visibleRows = sample
    ? rows
    : rows
        .sort(
          (a, b) =>
            Number(tokenPassed(b)) - Number(tokenPassed(a)) ||
            b.liquidity - a.liquidity,
        )
        .slice(0, rowLimit);
  return (
    <>
      <div className="lab-screen-stats">
        <Metric
          label={sample ? "Sample universe" : "Screened universe"}
          value={tokens.length}
          note={
            sample
              ? "Fictional Solana tokens"
              : "Solana tokens in the latest screen"
          }
        />
        <Metric
          label="Passed screen"
          value={passed}
          note="Eligible for strategy evaluation"
        />
        <Metric
          label="Rejected"
          value={rejected}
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
                    : rejected}
              </span>
            </button>
          ))}
        </div>
        <Search value={q} onChange={(v) => set("q", v)} />
      </div>
      <section className="lab-panel">
        <SectionHead
          title="The screened universe"
          note={`${rows.length} matches${
            sample
              ? " · sample screen at 08:30 UTC"
              : screenAt
                ? ` · screened ${timestamp(screenAt)} UTC`
                : ""
          }`}
          action={<Badge>{sample ? "Fixed sample" : "Latest screen"}</Badge>}
        />
        {rows.length > visibleRows.length && (
          <p className="lab-panel-note">
            Showing {visibleRows.length} of {rows.length} — search to find
            others
          </p>
        )}
        {visibleRows.length ? (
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
                {visibleRows.map((t) => (
                  <tr key={tokenKey(t)}>
                    <td>
                      <TokenName symbol={t.symbol} />
                    </td>
                    <td className="lab-numeric">
                      {t.price > 0 ? price(t.price) : "—"}
                      <small>
                        {Number.isFinite(t.change) ? (
                          <Change value={t.change} percent />
                        ) : (
                          "—"
                        )}
                      </small>
                    </td>
                    <td className="lab-numeric">{compact(t.liquidity)}</td>
                    <td className="lab-numeric">{compact(t.volume)}</td>
                    <td>{t.age} days</td>
                    <td>
                      <Badge tone={tokenPassed(t) ? "positive" : "negative"}>
                        {!tokenPassed(t) ? (
                          <WarningCircleIcon size={15} aria-hidden />
                        ) : (
                          <CheckCircleIcon size={15} aria-hidden />
                        )}
                        {tokenPassed(t) ? "Passed" : "Rejected"}
                      </Badge>
                      <small>
                        {t.reasons.join(" · ") ||
                          (tokenPassed(t) ? "All 6 checks passed" : "—")}
                      </small>
                    </td>
                    <td>
                      <button
                        className="lab-text-button"
                        onClick={() => set("token", tokenKey(t))}
                        id={`screen-${tokenKey(t)}`}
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
            document.getElementById(`screen-${tokenKey(selected)}`)?.focus();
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
  const { status } = useLabView();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, [t.symbol]);
  const sample = status === "sample";
  const authorityUnknown = t.reasons.includes("Authority status unknown");
  const noPool = t.reasons.includes("No liquidity pool");
  const gapKnown = !t.reasons.includes("No reference price") && !noPool;
  const checks = [
    {
      label: "Pool liquidity",
      value: noPool ? "—" : usd(t.liquidity, 0),
      rule: "At least $100,000",
      pass: sample
        ? t.liquidity >= 100000
        : !noPool && !t.reasons.includes("Low liquidity"),
    },
    {
      label: "24h volume",
      value: noPool ? "—" : usd(t.volume, 0),
      rule: "At least $50,000",
      pass: sample
        ? t.volume >= 50000
        : !noPool && !t.reasons.includes("Low volume"),
    },
    {
      label: "Pool age",
      value: noPool ? "—" : `${t.age} days`,
      rule: "At least 3 days",
      pass: sample
        ? t.age >= 3
        : !noPool && !t.reasons.includes("Pool too young"),
    },
    {
      label: "Mint authority",
      value: t.mintRevoked
        ? "Revoked"
        : authorityUnknown
          ? "Unknown"
          : "Active",
      rule: "Must be revoked",
      pass: t.mintRevoked,
    },
    {
      label: "Freeze authority",
      value: t.freezeRevoked
        ? "Revoked"
        : authorityUnknown
          ? "Unknown"
          : "Active",
      rule: "Must be revoked",
      pass: t.freezeRevoked,
    },
    {
      label: "Price gap",
      value: Number.isFinite(t.gap) ? `${t.gap.toFixed(1)}%` : "—",
      rule: "No more than 2%",
      pass: sample
        ? t.gap <= 2
        : gapKnown && !t.reasons.includes("Price gap over 2%"),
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
          sample ? "Sample checks only. This is a fictional token." : undefined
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
