"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { ShieldWarningIcon } from "@phosphor-icons/react/dist/csr/ShieldWarning";
import { CrosshairIcon } from "@phosphor-icons/react/dist/csr/Crosshair";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { SealCheckIcon } from "@phosphor-icons/react/dist/csr/SealCheck";
import { LinkSimpleIcon } from "@phosphor-icons/react/dist/csr/LinkSimple";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useSearchParams } from "next/navigation";
import { findStopCase } from "@/lib/lab/watch";
import type { PositionDetail } from "@lab-contract/api";
import { createLabApi, STOP_PAGE_LIMIT } from "@/lib/lab/api";
import { usd, timestamp, type Book } from "@/lib/lab/mock-data";
import { labConfig, REFRESH_MS } from "@/lib/lab/source";
import {
  CASE_LABELS,
  caseState,
  createStopCardStore,
  elapsedText,
  evidenceDays,
  overrunText,
  rawUsdc,
  sampleStopDetail,
  sampleStopScorecard,
  stopCardStatus,
  stopEvidence,
  stopSummary,
  SAMPLE_STOP_BOOK,
  type CaseState,
  type EvidenceStep,
  type StopCardState,
  type StopCardStatus,
  type StopCase,
  type StopScorecard,
} from "@/lib/lab/stops";
import { LossBar, OutcomeStrip, StopPriceChart, type StopChartInput } from "./stop-charts";
import { EmptyState, InfoTip, Num, Panel, SidePanel, Tag, TokenName, type Tone } from "./ui";
import { FollowButton } from "./Wallet";
import { ArrowRightMotion, RotateCwMotion } from "./motion-icons";

/** Unset → the dated sample cards; set → the backend's B20 endpoint. */
const apiUrl = labConfig().apiUrl;

const CASE_TONE: Record<CaseState, Tone> = {
  within: "positive",
  over: "negative",
  closing: "warning",
  incomplete: "neutral",
};

const EVIDENCE_LABELS: Record<EvidenceStep["kind"], string> = {
  ENTRY_FILLED: "Bought",
  EXIT_TRIGGERED: "Stop triggered",
  EXIT_RETRY: "Quote retry",
  EXIT_FILLED: "Paper exit recorded",
};

const utc = (at: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(at));
const dayText = (at: string) => utc(at, { day: "numeric", month: "short", year: "numeric" });
const shortDay = (at: string) => utc(at, { day: "numeric", month: "short" });
const clockText = (at: string) => utc(at, { hour: "2-digit", minute: "2-digit", hour12: false });
/** Event times to the second: a stop and its retries are seconds apart. */
const momentText = (at: string) =>
  utc(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const money = (value: string | null) => (value === null ? "n/a" : usd(Number(value)));
/** Prices exactly as the backend recorded them. */
const priceText = (value: string | null) => (value === null ? "n/a" : `$${value}`);
const qtyText = (value: string) => Number(value).toLocaleString("en-US", { maximumFractionDigits: 6 });

/* ----------------------------------------------------------------- data */

type CardView = {
  status: "sample" | StopCardStatus;
  card: StopScorecard | null;
  pending: boolean;
  retry: () => void;
};

/**
 * The selected book's card. Live mode rereads every 30 seconds while the tab
 * is visible, because a closing stop can gain retries without a status event.
 */
function useStopCard(bookId: string, offset: number): CardView {
  const [state, setState] = useState<StopCardState | null>(null);
  const store = useRef<ReturnType<typeof createStopCardStore> | null>(null);
  useEffect(() => {
    if (!apiUrl) return;
    const api = createLabApi(apiUrl);
    const s = createStopCardStore({
      load: (book, from, signal) => api.stopScorecard(book, from, signal),
      onChange: setState,
    });
    store.current = s;
    const refresh = () => {
      if (document.visibilityState === "visible") s.refresh();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      s.dispose();
      store.current = null;
    };
  }, []);
  useEffect(() => {
    store.current?.select(bookId, offset);
  }, [bookId, offset]);

  if (!apiUrl)
    return { status: "sample", card: sampleStopScorecard(bookId), pending: false, retry: () => {} };
  const current = state?.bookId === bookId ? state : null;
  return {
    status: current ? stopCardStatus(current) : "loading",
    card: current?.card ?? null,
    pending: current?.pending ?? true,
    retry: () => store.current?.refresh(),
  };
}

type DetailView =
  | { state: "loading" | "error" | "none" }
  | { state: "ready"; detail: PositionDetail };

/** The position's public timeline, fetched on demand so off-page cases work too. */
function useStopDetail(positionId: string): DetailView & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [live, setLive] = useState<{ key: string; detail: PositionDetail | null } | null>(null);
  const key = `${positionId}#${attempt}`;
  useEffect(() => {
    if (!apiUrl) return;
    const controller = new AbortController();
    createLabApi(apiUrl)
      .position(positionId, controller.signal)
      .then(
        (detail) => setLive({ key, detail }),
        () => {
          if (!controller.signal.aborted) setLive({ key, detail: null });
        },
      );
    return () => controller.abort();
  }, [positionId, key]);
  const retry = () => setAttempt((n) => n + 1);
  if (!apiUrl) {
    const detail = sampleStopDetail(positionId);
    return detail ? { state: "ready", detail, retry } : { state: "none", retry };
  }
  if (live?.key !== key) return { state: "loading", retry };
  return live.detail ? { state: "ready", detail: live.detail, retry } : { state: "error", retry };
}

/* ----------------------------------------------------------------- panel */

/** B20: did this strategy's paper stops exit inside the loss planned at entry? */
/** Put the open case in the URL (`?case=<position>#stops`) so it can be shared and reopened. */
function writeCaseParam(positionId: string | null) {
  const url = new URL(window.location.href);
  if (positionId) url.searchParams.set("case", positionId);
  else url.searchParams.delete("case");
  if (positionId) url.hash = "stops";
  window.history.replaceState(window.history.state, "", url);
}

/**
 * The case a shared link names. Found on the loaded page, as the worst case,
 * or on an older page, then opened once. A link to a case the book doesn't
 * have says so instead of opening nothing.
 */
function useLinkedCase(bookId: string, card: StopScorecard | null, onFound: (stop: StopCase) => void) {
  const linked = useSearchParams().get("case");
  const [result, setResult] = useState<{ id: string; missing: boolean } | null>(null);
  const found = useEffectEvent(onFound);
  useEffect(() => {
    if (!linked || !card || result?.id === linked) return;
    let live = true;
    const load = (from: number) =>
      apiUrl ? createLabApi(apiUrl).stopScorecard(bookId, from) : Promise.resolve(sampleStopScorecard(bookId));
    findStopCase(card, linked, load).then(
      (stop) => {
        if (!live) return;
        setResult({ id: linked, missing: !stop });
        if (stop) found(stop);
      },
      () => live && setResult({ id: linked, missing: true }),
    );
    return () => {
      live = false;
    };
  }, [linked, card, bookId, result?.id]);
  return result?.missing && result.id === linked ? linked : null;
}

export function StopOutcomes({ book }: { book: Book }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<StopCase | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const view = useStopCard(book.id, offset);
  const show = (stop: StopCase) => {
    setSelected(stop);
    setPanelOpen(true);
  };
  const open = (stop: StopCase) => {
    show(stop);
    writeCaseParam(stop.position_id);
  };
  const missing = useLinkedCase(book.id, view.card, show);
  const copyLink = () => {
    if (!selected) return;
    const url = new URL(`/books/${book.id}`, window.location.origin);
    url.searchParams.set("case", selected.position_id);
    url.hash = "stops";
    navigator.clipboard?.writeText(url.toString()).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <Panel
      id="stops"
      className="lt-stops"
      title="Fixed-stop outcomes"
      icon={ShieldCheckIcon}
      hint="Every paper stop this strategy has hit, graded against the loss it planned when the position opened. Marks come from CoinGecko, exit quotes from Jupiter. Trailing, time and manual exits are not counted here."
      action={<CardStamp view={view} />}
    >
      {missing && (
        <p className="lt-callout warning" role="status">
          <WarningCircleIcon size={18} aria-hidden />
          <span>The linked stop ({missing}) isn’t in {book.name}’s record.</span>
        </p>
      )}
      <CardBody view={view} book={book} onOpen={open} offset={offset} onPage={setOffset} />
      <SidePanel
        open={panelOpen}
        onClose={() => {
          setPanelOpen(false);
          writeCaseParam(null);
        }}
        title={selected ? `${selected.token.symbol} stop` : "Stop"}
        icon={CrosshairIcon}
        sub={`${book.name} · paper position`}
        wide
        footer={
          <div className="lt-stops-follow">
            <span>Decide whether to follow this strategy&apos;s next alerts.</span>
            <button type="button" className="lt-button small ghost" onClick={copyLink} aria-live="polite">
              {copied ? <CheckIcon size={15} weight="bold" aria-hidden /> : <LinkSimpleIcon size={15} aria-hidden />}
              {copied ? "Link copied" : "Copy link"}
            </button>
            <FollowButton bookId={book.id} />
          </div>
        }
      >
        {selected && <StopCaseDetail key={selected.position_id} stop={selected} />}
      </SidePanel>
    </Panel>
  );
}

function CardStamp({ view }: { view: CardView }) {
  const at = view.card?.as_of;
  if (!at) return null;
  switch (view.status) {
    case "sample":
      return <Tag tone="warning">Sample · {shortDay(at)}, {clockText(at)} UTC</Tag>;
    case "stale":
      return (
        <Tag tone="warning" icon={ArrowClockwiseIcon}>
          Couldn&apos;t refresh · as of {clockText(at)} UTC
        </Tag>
      );
    case "ready":
      return <span className="lt-stops-stamp">Updated {clockText(at)} UTC</span>;
    default:
      return null;
  }
}

function CardBody({
  view,
  book,
  onOpen,
  offset,
  onPage,
}: {
  view: CardView;
  book: Book;
  onOpen: (stop: StopCase) => void;
  offset: number;
  onPage: (offset: number) => void;
}) {
  const { card, status } = view;
  if (status === "loading" && !card)
    return (
      <div className="lt-skeleton lt-stops-skeleton" role="status" aria-label="Loading stop outcomes">
        <span className="h" />
        <span />
        <span />
      </div>
    );
  if (status === "error" || !card)
    return (
      <EmptyState
        icon={ShieldWarningIcon}
        tone="negative"
        title="Couldn’t load stop outcomes"
        action={
          <button type="button" className="lt-button small" onClick={view.retry}>
            <RotateCwMotion size={15} /> Try again
          </button>
        }
      >
        The backend didn&apos;t answer. Nothing here is filled in from sample data.
      </EmptyState>
    );
  const s = stopSummary(card);
  if (!s.triggered)
    return status === "sample" && book.id !== SAMPLE_STOP_BOOK ? (
      <EmptyState
        icon={CrosshairIcon}
        title="No sample stops for this strategy"
        action={
          <Link className="lt-button small" href={`/books/${SAMPLE_STOP_BOOK}#stops`}>
            See the Trending Control sample <ArrowRightMotion size={14} />
          </Link>
        }
      >
        The sample walkthrough lives on Trending Control. Live data grades every strategy.
      </EmptyState>
    ) : (
      <EmptyState icon={CrosshairIcon} title="No stops hit yet">
        When this strategy&apos;s fixed stop fires, the exit is graded here against the loss it planned at entry.
      </EmptyState>
    );

  const { items, total, limit } = card.cases;
  const lossScale =
    Math.max(
      1,
      ...[...items, ...(s.worst ? [s.worst] : [])].flatMap((c) => [
        Number(c.planned_loss_usd ?? 0),
        c.outcome.state === "resolved" ? Number(c.outcome.paper_loss_usd) : 0,
      ]),
    ) * 1.08;
  return (
    <div className="lt-stops-body" aria-busy={view.pending}>
      <div className="lt-stops-top">
        <div className="lt-stops-grade">
          {s.graded ? (
            <>
              <Num className="xl">
                {s.within} <small>of {s.graded}</small>
              </Num>
              <span>
                graded {s.graded === 1 ? "exit" : "exits"} within budget · {s.withinPct!.toFixed(0)}%
              </span>
            </>
          ) : (
            <>
              <strong>No graded exits yet</strong>
              <span>A stop is graded once its paper exit is recorded and reconciled.</span>
            </>
          )}
        </div>
        <p className="lt-stops-since">
          <b className="lt-num">{s.triggered}</b> {s.triggered === 1 ? "stop" : "stops"} hit
          {card.first_trigger_at && <> since {dayText(card.first_trigger_at)}</>}
          <InfoTip>
            Closed stops are graded, or marked incomplete when their records don&apos;t reconcile. Still closing means
            no usable exit quote yet. Every stop stays in the count.
          </InfoTip>
        </p>
      </div>
      <OutcomeStrip
        counts={{ within: s.within, over: s.over, incomplete: s.incomplete, closing: s.stillClosing }}
      />

      {s.worst && (
        <button type="button" className="lt-stops-worst" onClick={() => onOpen(s.worst!)}>
          <span className="lt-stops-worst-head">
            <span className="lt-stops-worst-label">Largest overrun</span>
            <TokenName symbol={s.worst.token.symbol} sub={`Stopped ${timestamp(s.worst.triggered_at)} UTC`} />
          </span>
          <span className="lt-stops-worst-bar">
            <LossBar
              planned={Number(s.worst.planned_loss_usd)}
              paper={Number(s.worst.outcome.paper_loss_usd)}
              state="over"
              max={Math.max(Number(s.worst.planned_loss_usd), Number(s.worst.outcome.paper_loss_usd)) * 1.08}
            />
            <span className="lt-stops-worst-key">
              <span><i className="paper" />Paper −{money(s.worst.outcome.paper_loss_usd)}</span>
              <span><i className="plan" />Plan −{money(s.worst.planned_loss_usd)}</span>
            </span>
          </span>
          <span className="lt-stops-worst-verdict">
            <b className="lt-num">{overrunText(s.worst.outcome)}</b>
            <span>
              {elapsedText(s.worst.outcome.elapsed_ms)} from stop to fill · {s.worst.retry_count}{" "}
              {s.worst.retry_count === 1 ? "retry" : "retries"}
            </span>
          </span>
          <ArrowRightMotion size={18} className="lt-stops-worst-go" />
        </button>
      )}

      <div className="lt-stop-list" role="list" aria-label="Stops, newest first">
        <div className="lt-stop-head" aria-hidden>
          <span>Token</span>
          <span>Result</span>
          <span>Loss against plan</span>
          <span className="r">Difference</span>
          <span className="r">Stop to fill</span>
          <span className="r">Retries</span>
          <span />
        </div>
        {items.map((stop) => {
          const state = caseState(stop);
          const o = stop.outcome.state === "resolved" ? stop.outcome : null;
          const planned = stop.planned_loss_usd === null ? null : Number(stop.planned_loss_usd);
          const paper = o ? Number(o.paper_loss_usd) : null;
          return (
            <div role="listitem" key={stop.position_id}>
              <button type="button" className="lt-stop-row" onClick={() => onOpen(stop)}>
                <span className="token">
                  <TokenName symbol={stop.token.symbol} size={26} />
                </span>
                <span className="tag">
                  <Tag tone={CASE_TONE[state]}>{CASE_LABELS[state]}</Tag>
                </span>
                <span className="bar">
                  <LossBar planned={planned} paper={paper} state={state} max={lossScale} />
                  <small className="lt-num">
                    {paper !== null
                      ? `−${usd(paper)} of −${money(stop.planned_loss_usd)} planned`
                      : planned !== null
                        ? `Plan −${usd(planned)} · no exit yet`
                        : "No plan recorded"}
                  </small>
                </span>
                <span className={`diff lt-num ${o ? (o.within_budget ? "lt-pos" : "lt-neg") : "lt-muted none"}`}>
                  {o ? overrunText(o) : "n/a"}
                </span>
                <span className="fill lt-num">
                  <em>Stop to fill</em>
                  {o ? elapsedText(o.elapsed_ms) : state === "closing" ? "Waiting" : "n/a"}
                </span>
                <span className="retries lt-num">
                  <em>Retries</em>
                  {stop.retry_count}
                </span>
                <ArrowRightIcon size={15} aria-hidden className="go" />
              </button>
            </div>
          );
        })}
      </div>

      {total > limit && (
        <div className="lt-stops-pager">
          <span className="lt-num">
            {offset + 1} to {Math.min(offset + items.length, total)} of {total}
          </span>
          <button
            type="button"
            className="lt-icon-button"
            aria-label="Previous stops"
            disabled={offset === 0 || view.pending}
            onClick={() => onPage(Math.max(0, offset - STOP_PAGE_LIMIT))}
          >
            <ArrowLeftIcon size={16} aria-hidden />
          </button>
          <button
            type="button"
            className="lt-icon-button"
            aria-label="Next stops"
            disabled={offset + limit >= total || view.pending}
            onClick={() => onPage(offset + STOP_PAGE_LIMIT)}
          >
            <ArrowRightIcon size={16} aria-hidden />
          </button>
        </div>
      )}

      <p className="lt-note">
        <FlaskIcon size={15} aria-hidden />
        <span>
          Planned loss is the entry cost minus what the full position would fetch at its fixed stop, after the
          exit fee estimated at entry. Paper loss uses the recorded full-size Jupiter quote. No transaction was sent.
        </span>
      </p>
      <div className="lt-stops-cta">
        <span>
          <strong>Seen enough to act on this strategy?</strong>
          Following sends its next trades to your wallet as alerts you approve.
        </span>
        <FollowButton bookId={book.id} />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- drill-down */

/** Chart prices from the graded case alone, so off-page cases draw too. */
function chartInput(stop: StopCase, retries: number): StopChartInput | null {
  const qty = stop.qty === null ? 0 : Number(stop.qty);
  if (!(qty > 0)) return null;
  const o = stop.outcome.state === "resolved" ? stop.outcome : null;
  const amount = o ? Number(o.shortfall_usd) : 0;
  return {
    entry: Number(stop.entry_cost_usd) / qty,
    stop: Number(stop.stop_price),
    trigger: stop.trigger_price === null ? null : Number(stop.trigger_price),
    exit: o ? Number(o.net_proceeds_usd) / qty : null,
    state: caseState(stop),
    retries,
    gapLabel: !o
      ? null
      : !o.within_budget
        ? amount > 0
          ? `${usd(amount)} over`
          : "<$0.01 over"
        : amount === 0
          ? "On plan"
          : `${usd(Math.abs(amount))} under`,
  };
}

function StopCaseDetail({ stop }: { stop: StopCase }) {
  const state = caseState(stop);
  const o = stop.outcome.state === "resolved" ? stop.outcome : null;
  const detail = useStopDetail(stop.position_id);
  const steps = detail.state === "ready" ? stopEvidence(detail.detail, stop) : [];
  const retries = steps.filter((s) => s.kind === "EXIT_RETRY");
  const days = evidenceDays(steps);
  const chart = chartInput(stop, retries.length || stop.retry_count);
  return (
    <div className="lt-detail">
      <div className="lt-detail-hero">
        <TokenName symbol={stop.token.symbol} sub={`Entry ${money(stop.entry_cost_usd)}`} size={40} />
        <Tag tone={CASE_TONE[state]}>{CASE_LABELS[state]}</Tag>
      </div>

      {o && (
        <div className="lt-detail-pnl">
          <strong className={`lt-num lt-stops-verdict ${o.within_budget ? "lt-pos" : "lt-neg"}`}>
            {overrunText(o)}
          </strong>
          <span>
            Paper loss {money(o.paper_loss_usd)} against a planned {money(stop.planned_loss_usd)} ·{" "}
            {Number(o.shortfall_pct_of_entry) > 0 ? "+" : ""}
            {o.shortfall_pct_of_entry}% of the entry
          </span>
        </div>
      )}

      {chart && <StopPriceChart {...chart} />}

      <ol className="lt-stops-walk">
        <li>
          <strong>Planned at entry</strong>
          <dl className="lt-facts">
            <div>
              <dt>Entry cost</dt>
              <dd className="lt-num">{money(stop.entry_cost_usd)}</dd>
            </div>
            <div>
              <dt>Fixed stop</dt>
              <dd className="lt-num">
                {priceText(stop.stop_price)}
                {stop.qty && <small> × {qtyText(stop.qty)} {stop.token.symbol}</small>}
              </dd>
            </div>
            <div>
              <dt>Exit fee estimate</dt>
              <dd className="lt-num">{money(stop.planned_exit_fee_usd)}</dd>
            </div>
            <div>
              <dt>Planned loss</dt>
              <dd className="lt-num">{stop.planned_loss_usd ? `−${money(stop.planned_loss_usd)}` : "n/a"}</dd>
            </div>
          </dl>
        </li>
        <li>
          <strong>Stop triggered</strong>
          {stop.triggered_at ? (
            <p>
              CoinGecko mark <b className="lt-num">{priceText(stop.trigger_price)}</b> at{" "}
              <span className="lt-num">{momentText(stop.triggered_at)} UTC</span>
              {stop.trigger_seq !== null && <span className="lt-muted"> · journal #{stop.trigger_seq}</span>}
            </p>
          ) : (
            <p className="lt-muted">The trigger event is missing from the records.</p>
          )}
          <small>This is when the engine saw the mark. The market may have crossed the stop a little earlier.</small>
        </li>
        <li>
          <strong>
            {stop.retry_count} quote {stop.retry_count === 1 ? "retry" : "retries"}
          </strong>
          {retries.length > 0 ? (
            <ul className="lt-stops-retries">
              {retries.map((r) => (
                <li key={r.seq}>
                  <span className="lt-num">{momentText(r.at)} UTC</span>
                  {r.note && <span> · {r.note}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <small>
              {stop.retry_count === 0
                ? o
                  ? "The first full-size quote was usable."
                  : "No retries recorded yet."
                : detail.state === "loading"
                  ? "Loading the retry times…"
                  : "Each retry is a public journal row for this position."}
            </small>
          )}
        </li>
        <li className={o ? "" : "pending"}>
          {o ? (
            <>
              <strong>Paper exit</strong>
              <dl className="lt-facts">
                <div>
                  <dt>Jupiter quote, whole position</dt>
                  <dd className="lt-num">{usd(rawUsdc(o.quote_out_raw))}</dd>
                </div>
                <div>
                  <dt>Exit fee</dt>
                  <dd className="lt-num">{money(o.exit_fee_usd)}</dd>
                </div>
                <div>
                  <dt>Net proceeds</dt>
                  <dd className="lt-num">{money(o.net_proceeds_usd)}</dd>
                </div>
                <div>
                  <dt>Stop to fill</dt>
                  <dd className="lt-num">
                    {elapsedText(o.elapsed_ms)} <small>· journal #{o.fill_seq}</small>
                  </dd>
                </div>
              </dl>
            </>
          ) : state === "closing" ? (
            <>
              <strong>Waiting for a usable quote</strong>
              <small>No exit is recorded yet, so this stop has no result. It counts as still closing.</small>
            </>
          ) : (
            <>
              <strong>Not graded</strong>
              <small>
                The position closed, but its records don&apos;t reconcile. It counts as closed with no grade rather than
                being guessed.
              </small>
            </>
          )}
        </li>
      </ol>

      <section className="lt-stops-evidence">
        <h3>
          <SealCheckIcon size={17} aria-hidden /> Journal evidence
        </h3>
        {detail.state === "loading" && <p className="lt-muted">Loading the public journal rows…</p>}
        {detail.state === "error" && (
          <p className="lt-callout negative">
            <ShieldWarningIcon size={17} aria-hidden />
            <span>
              Couldn&apos;t load this position&apos;s journal rows.{" "}
              <button type="button" className="lt-text-button" onClick={detail.retry}>
                Try again
              </button>
            </span>
          </p>
        )}
        {detail.state === "none" && (
          <p className="lt-muted">The sample includes journal rows for the largest overrun only.</p>
        )}
        {detail.state === "ready" && (
          <>
            <ol className="lt-timeline">
              {steps.map((step) => (
                <li key={step.seq} className={step.graded ? "graded" : ""}>
                  <strong>{EVIDENCE_LABELS[step.kind]}</strong>
                  <span className="lt-num">
                    #{step.seq} · {momentText(step.at)} UTC
                  </span>
                  {step.note && <small>{step.note}</small>}
                </li>
              ))}
            </ol>
            {days.length > 0 && (
              <p className="lt-note">
                <SealCheckIcon size={15} aria-hidden />
                <span>
                  {days.length > 1 ? "These rows span" : "These rows are in"} the UTC{" "}
                  {days.length > 1 ? "days" : "day"} {days.map((d) => dayText(`${d}T00:00:00Z`)).join(" and ")}.{" "}
                  {apiUrl ? (
                    <Link className="lt-text-link" href="/proofs">
                      Check {days.length > 1 ? "those days" : "that day"} in Proofs
                    </Link>
                  ) : (
                    "Sample rows are not sealed on chain."
                  )}
                </span>
              </p>
            )}
          </>
        )}
      </section>

      <p className="lt-note">
        <FlaskIcon size={15} aria-hidden />
        <span>
          Against plan = planned net proceeds − recorded net proceeds. It includes the mark&apos;s move past the stop,
          the quoted sale and any fee change, so not all of it is slippage.
        </span>
      </p>
    </div>
  );
}
