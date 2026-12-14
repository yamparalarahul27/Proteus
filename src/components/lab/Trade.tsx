"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { books as sampleBooks, price, timestamp, usd, type BookId } from "@/lib/lab/mock-data";
import { subscribePaper } from "@/lib/lab/paper";
import {
  WalletApiError,
  walletErrorText,
  toBase64,
  fromBase64,
  type BookSummary,
  type PreparedSignal,
  type Signal,
  type SubmitResult,
  type WalletPosition,
} from "@/lib/lab/wallet";
import { tokenImage } from "@/lib/lab/api";
import { exitsBody, exitsChanged, moveOf, trailStart, USER_STOPS_LIVE, type Exits } from "@/lib/lab/exits";
import { exitPlan } from "@/lib/lab/plan";
import { quoteReceive } from "@/lib/lab/quote";
import { useLab, useShell } from "./context";
import { PaperSetup, PaperStart, usePaper } from "./Paper";
import { QuoteFacts } from "./QuoteFacts";
import { ChecksSquare, SideBadge, SignalTimer } from "./SignalParts";
import { BOOK_ICONS, SERIES_CLASS } from "./Strategies";
import { SignalMarket, TokenFacts } from "./TokenFacts";
import { StopLadder } from "./StopLadder";
import { Change, duration, EmptyState, IconSwap, InfoTip, Num, Page, Panel, SidePanel, Solana, Tag, TokenName, type Tone, useMedia, useNow } from "./ui";
import { useWallet } from "./wallet-context";
import { ArrowClockwiseIcon, ArrowDownRightIcon, ArrowLeftIcon, ArrowUpRightIcon, BellRingingIcon, CaretDownIcon, CheckCircleIcon, CheckIcon, CircleNotchIcon, ClockCounterClockwiseIcon, CoinsIcon, HandTapIcon, KeyIcon, PenNibIcon, PlugsIcon, ShieldCheckIcon, SignatureIcon, SkipForwardIcon, StrategyIcon, SwapIcon, WalletIcon, WarningCircleIcon, WarningIcon } from "./icons";

const POLL_MS = 15_000;
/** The paper desk answers on this device, so it checks often. */
const PAPER_POLL_MS = 2_000;
const ACTIVE = new Set<Signal["status"]>(["pending", "prepared"]);
const SIGNAL_STATUS: Record<Signal["status"], { label: string; tone: Tone }> = {
  pending: { label: "Waiting for you", tone: "brand" },
  prepared: { label: "Quote ready", tone: "brand" },
  submitted: { label: "Confirming", tone: "warning" },
  filled: { label: "Filled", tone: "positive" },
  expired: { label: "Expired", tone: "neutral" },
  skipped: { label: "Skipped", tone: "neutral" },
  rejected: { label: "Blocked by risk", tone: "negative" },
  failed: { label: "Failed", tone: "negative" },
};
// A strategy you follow sends signals; one the backend runs another way says so on its row.
const QUIET_MODE: Partial<Record<BookSummary["live_mode"], string>> = {
  auto: "Trades its own wallet",
  off: "Paper only",
};

const STEPS = [
  { icon: StrategyIcon, title: "Follow a strategy", text: "Pick the rule set you trust." },
  { icon: BellRingingIcon, title: "Get a signal", text: "When it wants to buy or sell, you hear first." },
  { icon: PenNibIcon, title: "Review and sign", text: "Check the Jupiter quote, then approve in your wallet." },
];

function HowItWorks() {
  return (
    <ol className="lt-howto">
      {STEPS.map(({ icon: StepIcon, title, text }, i) => (
        <li key={title}>
          <span className="lt-howto-icon">
            <StepIcon size={22} weight="duotone" aria-hidden />
            <b>{i + 1}</b>
          </span>
          <strong>{title}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}

type Desk = {
  books: BookSummary[] | null;
  signals: Signal[] | null;
  positions: WalletPosition[] | null;
  error: string | null;
};

function useDesk() {
  const w = useWallet();
  const { api, session, expireSession } = w;
  const [desk, setDesk] = useState<Desk>({ books: null, signals: null, positions: null, error: null });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!api || !session) return;
    let live = true;
    const load = () =>
      Promise.all([api.books(), api.signals(session.token), api.positions(session.token)]).then(
        ([books, signals, positions]) =>
          live && setDesk({ books, signals, positions: positions.items, error: null }),
        (e: unknown) => {
          if (!live) return;
          if (e instanceof WalletApiError && e.status === 401) expireSession();
          setDesk((d) => ({ ...d, error: walletErrorText(e) }));
        },
      );
    load();
    const timer = window.setInterval(load, w.paper ? PAPER_POLL_MS : POLL_MS);
    // A paper fill or a fast-forward step shows at once.
    const unsubscribe = w.paper ? subscribePaper(load) : undefined;
    return () => {
      live = false;
      window.clearInterval(timer);
      unsubscribe?.();
    };
    // expireSession changes identity each render; the session token is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, session?.token, tick, w.paper]);
  return { desk, refresh };
}

export function Trade() {
  const w = useWallet();
  const { openWallet } = useShell();
  const { live } = useLab();
  const paper = usePaper();
  const setup = !!paper?.setup;

  if (!w.account)
    return (
      <Page title="Trade" sub="Turn a strategy’s signals into real swaps, signed by your own wallet.">
        {setup && <PaperSetup />}
        {/* While the paper setup runs, its card is the one way in: no second "Connect wallet". */}
        {!setup && (
          <Panel className="lt-trade-intro">
            <div className="lt-trade-intro-main">
              <HowItWorks />
              <div className="lt-trade-cta">
                <button type="button" className="lt-button primary large" onClick={() => openWallet()}>
                  <WalletIcon size={20} /> Connect wallet
                </button>
                <ul className="lt-safety inline">
                  <li><KeyIcon size={16} aria-hidden /> Keys stay in your wallet</li>
                  <li><HandTapIcon size={16} aria-hidden /> You approve every trade</li>
                </ul>
              </div>
            </div>
            <Image className="lt-trade-art" src="/art/hand-coins.png" width={645} height={720} sizes="200px" alt="" />
          </Panel>
        )}
        {!setup && <PaperStart />}
        {!live && (
          <p className="lt-callout warning">
            <PlugsIcon size={18} aria-hidden />
            <span>This preview runs on sample data. You can connect a wallet; signals and swaps start once the app is connected to the Lab backend.</span>
          </p>
        )}
      </Page>
    );

  if (!w.api)
    return (
      <Page title="Trade" sub="Turn a strategy’s signals into real swaps, signed by your own wallet.">
        <EmptyState icon={PlugsIcon} tone="warning" title="Wallet connected. The backend isn’t.">
          This preview runs on sample data, so there are no signals to sign. Trading turns on when
          the app is deployed with the Lab backend.
        </EmptyState>
        <Panel className="lt-trade-intro">
          <HowItWorks />
        </Panel>
        <PaperStart />
      </Page>
    );

  if (!w.session)
    return (
      <Page title="Trade" sub="Turn a strategy’s signals into real swaps, signed by your own wallet.">
        {w.paper && <PaperSetup />}
        {/* The setup card's "Sign in" step is this same action. */}
        {!(w.paper && setup) && (
          <EmptyState
            icon={SignatureIcon}
            title="Sign in with your wallet"
            action={
              <button type="button" className="lt-button primary" onClick={() => w.signIn()} disabled={w.busy === "signing-in"}>
                <SignatureIcon size={17} aria-hidden />
                {w.busy === "signing-in" ? "Approve in your wallet…" : "Sign message"}
              </button>
            }
          >
            Your wallet signs a short message to prove the address is yours. It is not a
            transaction and costs nothing.
          </EmptyState>
        )}
        {w.error && (
          <p className="lt-callout negative" role="alert">
            <WarningCircleIcon size={18} aria-hidden />
            <span>{w.error}</span>
          </p>
        )}
      </Page>
    );

  return <Desk />;
}

function Desk() {
  const w = useWallet();
  const { desk, refresh } = useDesk();
  const now = useNow();
  const [review, setReview] = useState<Signal | null>(null);
  // On desktop a signal's review opens inside its row; a phone keeps the bottom sheet.
  const inline = useMedia("(min-width: 901px)");
  // Wide enough for a sixth column in each signal row: the token's price and chart.
  const wide = useMedia("(min-width: 1181px)");
  const closeReview = () => {
    setReview(null);
    refresh();
  };
  // Open in its row, a signal is lit until the pointer or focus reaches it: by then it has been seen.
  const [seen, setSeen] = useState<string | null>(null);
  const openReview = (s: Signal) => {
    setSeen(null);
    setReview(s);
  };
  const unseen = (id: string) => inline && review?.id === id && seen !== id;
  const [exitsOf, setExitsOf] = useState<WalletPosition | null>(null);
  const waiting = (desk.signals ?? []).filter((s) => ACTIVE.has(s.status) && (!now || Date.parse(s.expires_at) > now));
  // Signed, skipped or expired while its review is open in the row, a signal keeps its row until closed.
  const rows = (desk.signals ?? []).filter((s) => waiting.includes(s) || (inline && s.id === review?.id));
  const recent = (desk.signals ?? []).filter((s) => !rows.includes(s)).slice(0, 12);
  const followed = new Set(w.following ?? []);
  const bookName = (id: string) => desk.books?.find((b) => b.id === id)?.name ?? id;
  const openPositions = (desk.positions ?? []).filter((p) => p.status !== "closed");
  const closedPositions = (desk.positions ?? []).filter((p) => p.status === "closed");

  async function skip(signal: Signal) {
    if (!w.api || !w.session) return;
    // Skipped from its row while its review is open: done with it, so the review closes.
    if (review?.id === signal.id) setReview(null);
    try {
      await w.api.skip(w.session.token, signal.id);
    } catch (e) {
      if (e instanceof WalletApiError && e.status === 401) w.expireSession();
    }
    refresh();
  }

  return (
    <Page
      title="Trade"
      sub="Signals from the strategies you follow. Nothing trades until you sign."
      actions={
        <button type="button" className="lt-button" onClick={refresh}>
          <ArrowClockwiseIcon size={16} /> Refresh
        </button>
      }
    >
      {w.paper && <PaperSetup onReview={openReview} onExits={setExitsOf} />}
      {desk.error && (
        <p className="lt-callout negative" role="alert">
          <WarningCircleIcon size={18} aria-hidden />
          <span>{desk.error}</span>
        </p>
      )}
      <div className="lt-grid desk">
        <Panel title="Signals waiting" icon={BellRingingIcon} className="span-all flush-body">
          {desk.signals === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading signals…" />
          ) : rows.length ? (
            <ul className="lt-rows lt-signal-list">
              {rows.map((s) => (
                <li
                  key={s.id}
                  id={`signal-${s.id}`}
                  className={`lt-row lt-signal-row${review?.id === s.id ? " is-reviewing" : ""}${inline && review?.id === s.id && seen === s.id ? " is-seen" : ""}`}
                  aria-current={review?.id === s.id ? "true" : undefined}
                  onMouseMove={unseen(s.id) ? () => setSeen(s.id) : undefined}
                  onFocus={unseen(s.id) ? () => setSeen(s.id) : undefined}
                >
                  <i className="lt-ticket-tear" aria-hidden />
                  <SideBadge side={s.side} />
                  <TokenName
                    symbol={s.token.symbol}
                    image={tokenImage(s.token.image_url)}
                    size={40}
                    sub={
                      <>
                        <i className={`swatch ${SERIES_CLASS[s.book_id as BookId] ?? ""}`} aria-hidden />
                        {bookName(s.book_id)}
                      </>
                    }
                  />
                  {wide && <SignalMarket mint={s.token.mint} />}
                  <span className="lt-signal-what">
                    {s.side === "buy" && (
                      <ChecksSquare
                        reason={s.reason}
                        open={inline ? review?.id === s.id : undefined}
                        onOpen={() => (review?.id === s.id && inline ? closeReview() : openReview(s))}
                      />
                    )}
                    <span className="lt-num-cell" title={s.reason}>
                      <Num>{s.notional_usd ? usd(Number(s.notional_usd)) : "Whole position"}</Num>
                      <small>{s.side === "buy" ? "to spend" : s.reason}</small>
                    </span>
                  </span>
                  {waiting.includes(s) ? (
                    <SignalTimer signal={s} now={now} />
                  ) : (
                    <span className="lt-signal-state">
                      <Tag tone={SIGNAL_STATUS[ACTIVE.has(s.status) ? "expired" : s.status].tone}>
                        {SIGNAL_STATUS[ACTIVE.has(s.status) ? "expired" : s.status].label}
                      </Tag>
                    </span>
                  )}
                  <span className="lt-row-actions">
                    <button type="button" className="lt-button small ghost" onClick={() => skip(s)} disabled={!waiting.includes(s)}>
                      <SkipForwardIcon size={15} aria-hidden /> Skip
                    </button>
                    <button
                      type="button"
                      className="lt-button small primary"
                      aria-expanded={inline ? review?.id === s.id : undefined}
                      onClick={() => (review?.id === s.id && inline ? closeReview() : openReview(s))}
                    >
                      {review?.id === s.id && inline ? "Close" : "Review"}
                      {inline && <CaretDownIcon size={15} className="lt-caret" aria-hidden />}
                    </button>
                  </span>
                  {inline && review?.id === s.id && (
                    <RowReview>
                      <Review signal={s} inline onDone={refresh} onBack={closeReview} />
                    </RowReview>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <IdleSignals followed={followed} books={desk.books} last={desk.signals?.[0] ?? null} now={now} />
          )}
        </Panel>

        <Panel title="Your positions" icon={CoinsIcon} className="span-2 flush-body">
          {desk.positions === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading…" />
          ) : openPositions.length || closedPositions.length ? (
            <ul className="lt-rows">
              {[...openPositions, ...closedPositions.slice(0, 8)].map((p) => {
                const pnl = Number(p.status === "closed" ? p.pnl_usd : p.unrealized_pnl_usd);
                return (
                  <li key={p.id} className="lt-row lt-mine-row">
                    <TokenName symbol={p.token.symbol} image={tokenImage(p.token.image_url)} sub={p.token.name} />
                    <span className="lt-num-cell">
                      <Num>{price(Number(p.entry_price))}</Num>
                      <small>entry</small>
                    </span>
                    <span className="lt-num-cell">
                      <Num>{price(Number(p.status === "closed" ? p.exit_price : p.last_price))}</Num>
                      <small>{p.status === "closed" ? "exit" : "now"}</small>
                    </span>
                    <span className="lt-num-cell">
                      <Change value={pnl} />
                      <small>{usd(Number(p.entry_cost_usd))} in</small>
                    </span>
                    <span>
                      {p.status === "closed" ? (
                        <Tag>{p.exit_reason ?? "Closed"}</Tag>
                      ) : (
                        <button type="button" className="lt-button small lt-exits-open" onClick={() => setExitsOf(p)}>
                          <ShieldCheckIcon size={15} aria-hidden />
                          Stop {price(Number(p.stop_price))}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={CoinsIcon} title="No positions yet">
              When you sign a buy signal and it fills, the position shows here with its stop and
              time limit. Exits arrive as sell signals for you to sign.
            </EmptyState>
          )}
        </Panel>

        <Panel title="Strategies you follow" icon={StrategyIcon} className="lt-follow-panel" hint="A strategy only sends signals when the backend runs it in alert mode.">
          {desk.books === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading…" />
          ) : (
            <ul className="lt-follow-list">
              {desk.books.map((b) => {
                const on = followed.has(b.id);
                const quiet = QUIET_MODE[b.live_mode];
                const BookIcon = BOOK_ICONS[b.id as BookId] ?? StrategyIcon;
                return (
                  <li key={b.id}>
                    <span className={`lt-follow-book ${SERIES_CLASS[b.id as BookId] ?? ""}`}>
                      <span className="lt-follow-icon" aria-hidden>
                        <BookIcon size={18} />
                      </span>
                      <span>
                        <span className="lt-follow-name">
                          <strong>{b.name}</strong>
                          {quiet && <Tag tone="neutral">{quiet}</Tag>}
                        </span>
                        <small title={b.description}>{b.description}</small>
                      </span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`Follow ${b.name}`}
                      className="lt-switch"
                      disabled={w.following === null}
                      onClick={() => w.setFollowing(b.id, !on)}
                    >
                      <i />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Recent signals" icon={ClockCounterClockwiseIcon} className="span-all">
          {recent.length ? (
            <ul className="lt-recent-strip" data-kubai-still>
              {recent.map((s) => {
                const st = SIGNAL_STATUS[ACTIVE.has(s.status) ? "expired" : s.status];
                return (
                  <li key={s.id} className={`lt-recent-card ${s.side}`}>
                    <span className="lt-side-icon" aria-hidden>
                      {s.side === "buy" ? <ArrowUpRightIcon size={13} weight="bold" /> : <ArrowDownRightIcon size={13} weight="bold" />}
                    </span>
                    <strong>
                      {s.side === "buy" ? "Buy" : "Sell"} {s.token.symbol}
                    </strong>
                    <Tag tone={st.tone}>{st.label}</Tag>
                    <InfoTip floating label={`More about this ${s.side} of ${s.token.symbol}`}>
                      {bookName(s.book_id)}, <span className="lt-num">{timestamp(s.created_at)} UTC</span>
                    </InfoTip>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={ClockCounterClockwiseIcon} title="Nothing yet">
              Signals you sign, skip or let expire are listed here.
            </EmptyState>
          )}
        </Panel>
      </div>

      <SidePanel
        open={!!review && !inline}
        onClose={closeReview}
        icon={SwapIcon}
        title={review ? `${review.side === "buy" ? "Buy" : "Sell"} ${review.token.symbol}` : "Review"}
        sub={review ? bookName(review.book_id) : undefined}
        wide
      >
        {review && <Review signal={review} onDone={refresh} onBack={closeReview} />}
      </SidePanel>

      <SidePanel
        open={!!exitsOf}
        onClose={() => setExitsOf(null)}
        icon={ShieldCheckIcon}
        title={exitsOf ? `Exits · ${exitsOf.token.symbol}` : "Exits"}
        sub={exitsOf ? bookName(exitsOf.book_id) : undefined}
      >
        {exitsOf && (
          <PositionExits
            key={exitsOf.id}
            p={exitsOf}
            onSaved={() => {
              setExitsOf(null);
              refresh();
            }}
          />
        )}
      </SidePanel>
    </Page>
  );
}

/** The empty signal list, told truthfully: what happened last and when the next chance is. */
function IdleSignals({
  followed,
  books,
  last,
  now,
}: {
  followed: Set<string>;
  books: BookSummary[] | null;
  last: Signal | null;
  now: number;
}) {
  if (!followed.size)
    return (
      <EmptyState icon={BellRingingIcon} title="No signals yet">
        Follow a strategy that sends signals. When it wants to trade, the signal shows up here.
      </EmptyState>
    );
  const mine = (books ?? []).filter((b) => followed.has(b.id));
  const sending = mine.filter((b) => b.live_mode === "alert" && b.enabled);
  const next = sending
    .map((b) => ({ name: b.name, at: Date.parse(b.next_run_at) }))
    .filter((b) => Number.isFinite(b.at))
    .sort((a, b) => a.at - b.at)[0];
  const lastStatus = last ? SIGNAL_STATUS[ACTIVE.has(last.status) ? "expired" : last.status] : null;
  return (
    <EmptyState icon={CheckCircleIcon} tone="positive" title="You’re caught up">
      <span className="lt-idle-facts">
        {last && lastStatus && (
          <span>
            Last signal: {last.side === "buy" ? "buy" : "sell"} {last.token.symbol},{" "}
            <Tag tone={lastStatus.tone}>{lastStatus.label}</Tag>{" "}
            <span className="lt-num">{now ? `${duration(now - Date.parse(last.created_at))} ago` : timestamp(last.created_at)}</span>
          </span>
        )}
        {sending.length ? (
          next && (
            <span>
              Next run: {next.name} at <span className="lt-num">{timestamp(new Date(next.at).toISOString())} UTC</span>
            </span>
          )
        ) : (
          <span>
            None of the strategies you follow sends signals right now. They run on paper only until the backend switches them to
            alert mode.
          </span>
        )}
      </span>
    </EmptyState>
  );
}

type Stage =
  | { name: "idle" }
  | { name: "quoting" }
  | { name: "ready"; prepared: PreparedSignal }
  | { name: "signing"; prepared: PreparedSignal }
  | { name: "sending"; prepared: PreparedSignal }
  | { name: "done"; result: SubmitResult }
  | { name: "skipping"; prepared?: PreparedSignal }
  | { name: "skipped" }
  | { name: "error"; message: string; prepared?: PreparedSignal };

/**
 * The review inside a signal's row. It brings the row into view (from the
 * paper setup it may sit below the fold), then grows from nothing to its full
 * height, clipped only while it grows; its parts rise in after (CSS).
 */
function RowReview({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.parentElement?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    if (still) return;
    const grow = el.animate(
      [{ height: "0px", opacity: 0 }, { height: `${el.offsetHeight}px`, opacity: 1 }],
      { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    el.style.overflow = "hidden";
    const settle = () => {
      el.style.overflow = "";
    };
    grow.onfinish = settle;
    return () => {
      grow.cancel();
      settle();
    };
  }, []);
  return (
    <div ref={ref} className="lt-signal-review">
      {children}
    </div>
  );
}

function Review({
  signal,
  onDone,
  onBack,
  inline = false,
}: {
  signal: Signal;
  onDone: () => void;
  onBack: () => void;
  /** Inside the signal's row on desktop: the row already names the token. */
  inline?: boolean;
}) {
  const w = useWallet();
  const now = useNow();
  const [stage, setStage] = useState<Stage>({ name: "idle" });

  async function quote() {
    if (!w.api || !w.session) return;
    setStage({ name: "quoting" });
    try {
      setStage({ name: "ready", prepared: await w.api.prepare(w.session.token, signal.id) });
    } catch (e) {
      if (e instanceof WalletApiError && e.status === 401) w.expireSession();
      setStage({ name: "error", message: walletErrorText(e) });
    }
  }

  async function sign(prepared: PreparedSignal) {
    if (!w.api || !w.session) return;
    setStage({ name: "signing", prepared });
    let signed: Uint8Array;
    try {
      signed = await w.signTransaction(fromBase64(prepared.transaction));
    } catch (e) {
      setStage({ name: "error", message: walletErrorText(e), prepared });
      return;
    }
    setStage({ name: "sending", prepared });
    try {
      const result = await w.api.submit(w.session.token, prepared.signal_id, prepared.request_id, toBase64(signed));
      setStage({ name: "done", result });
      onDone();
    } catch (e) {
      if (e instanceof WalletApiError && e.status === 401) w.expireSession();
      setStage({ name: "error", message: walletErrorText(e) });
    }
  }

  async function skipSignal() {
    if (!w.api || !w.session) return;
    const before = "prepared" in stage ? stage.prepared : undefined;
    setStage({ name: "skipping", prepared: before });
    try {
      await w.api.skip(w.session.token, signal.id);
      setStage({ name: "skipped" });
      onDone();
    } catch (e) {
      if (e instanceof WalletApiError && e.status === 401) w.expireSession();
      setStage({ name: "error", message: walletErrorText(e), prepared: before });
    }
  }

  const prepared = "prepared" in stage ? stage.prepared : undefined;
  const receive = prepared ? quoteReceive(signal, prepared) : null;
  const busy = stage.name === "signing" || stage.name === "sending" || stage.name === "skipping";
  const expiresAt = Date.parse(prepared?.expires_at ?? signal.expires_at);
  const expired = now > 0 && expiresAt <= now;

  return (
    <div className={`lt-review${inline ? " inline" : ""}`}>
      {!inline && (
        <div className="lt-detail-hero">
          <TokenName symbol={signal.token.symbol} image={tokenImage(signal.token.image_url)} sub={signal.reason} size={40} />
          <Tag tone={signal.side === "buy" ? "positive" : "warning"}>{signal.side === "buy" ? "Buy" : "Sell"}</Tag>
        </div>
      )}

      {stage.name === "skipped" ? (
        <EmptyState
          icon={CheckCircleIcon}
          title="Skipped"
          action={
            inline ? undefined : (
              <button type="button" className="lt-button" onClick={onBack}>
                <ArrowLeftIcon size={16} aria-hidden /> Back to signals
              </button>
            )
          }
        >
          Nothing was signed. The strategy keeps running, and its next signal shows up on the desk.
        </EmptyState>
      ) : stage.name === "done" ? (
        "position" in stage.result && stage.result.position ? (
          <EmptyState
            icon={CheckIcon}
            tone="positive"
            title={w.paper ? "Filled on paper" : "Filled"}
            action={
              inline ? undefined : (
                <button type="button" className="lt-button" onClick={onBack}>
                  <ArrowLeftIcon size={16} aria-hidden /> Back to the desk
                </button>
              )
            }
          >
            {signal.side === "buy"
              ? `You hold ${Number(stage.result.position.qty).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${signal.token.symbol}. The stop is ${price(Number(stage.result.position.stop_price))}.`
              : "The position is closed."}
          </EmptyState>
        ) : (
          <EmptyState
            icon={CircleNotchIcon}
            tone="warning"
            title={
              <>
                Sent, waiting for <Solana />
              </>
            }
          >
            Your swap was submitted. It shows as filled once the network confirms it. You can close this panel.
          </EmptyState>
        )
      ) : (
        <>
          <div className="lt-review-main">
            <QuoteFacts signal={signal} prepared={prepared} receive={receive} now={now} expiresAt={expiresAt} />

            {w.paper ? (
              <p className="lt-callout brand">
                <span>
                  A paper swap: the quote and price are simulated and nothing is sent. With your own wallet this step is a real swap on{" "}
                  <Solana />, routed by Jupiter.
                </span>
              </p>
            ) : (
              <p className="lt-callout warning">
                <WarningIcon size={18} aria-hidden />
                <span>
                  This is a real swap on <Solana /> mainnet, routed by Jupiter, from your own wallet. Check the amounts your wallet shows
                  before you approve.
                </span>
              </p>
            )}

            {receive && !receive.ok && (
              <p className="lt-callout negative" role="alert">
                <WarningCircleIcon size={18} aria-hidden />
                <span>{receive.reason}</span>
              </p>
            )}

            {stage.name === "error" && (
              <p className="lt-callout negative" role="alert">
                <WarningCircleIcon size={18} aria-hidden />
                <span>{stage.message}</span>
              </p>
            )}

            <div className="lt-review-actions">
              {!prepared ? (
                <button
                  type="button"
                  className="lt-button primary large"
                  onClick={quote}
                  disabled={stage.name === "quoting" || busy || expired}
                >
                  <IconSwap
                    show={stage.name === "quoting" ? "wait" : "go"}
                    icons={{
                      go: <SwapIcon size={18} />,
                      wait: <CircleNotchIcon size={18} className="lt-spin" />,
                    }}
                  />
                  {stage.name === "quoting" ? "Getting a quote…" : w.paper ? "Get a simulated quote" : "Get Jupiter quote"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="lt-button primary large"
                    onClick={() => sign(prepared)}
                    disabled={busy || expired || !receive?.ok}
                  >
                    <IconSwap
                      show={stage.name === "signing" || stage.name === "sending" ? "wait" : "go"}
                      icons={{
                        go: <PenNibIcon size={18} />,
                        wait: <CircleNotchIcon size={18} className="lt-spin" />,
                      }}
                    />
                    {stage.name === "signing"
                      ? "Approve in your wallet…"
                      : stage.name === "sending"
                        ? w.paper
                          ? "Filling on paper…"
                          : "Sending to Solana…"
                        : "Sign and send"}
                  </button>
                  <button type="button" className="lt-button" onClick={quote} disabled={busy}>
                    <ArrowClockwiseIcon size={16} /> New quote
                  </button>
                </>
              )}
            </div>
            {!inline && (
              <div className="lt-review-back">
                <button type="button" className="lt-button ghost small" onClick={onBack} disabled={busy}>
                  <ArrowLeftIcon size={15} aria-hidden /> Back to signals
                </button>
                <button type="button" className="lt-button ghost small" onClick={skipSignal} disabled={busy || expired}>
                  {stage.name === "skipping" ? "Skipping…" : "Skip this signal"}
                </button>
              </div>
            )}
          </div>

          <TokenFacts mint={signal.token.mint} symbol={signal.token.symbol} />
        </>
      )}
    </div>
  );
}

/**
 * A position's exits on the price ladder. On a real position the stop and the
 * trail start drag once B21 is deployed and NEXT_PUBLIC_LAB_USER_STOPS is
 * "on"; until then they're shown as stored. On a paper position they always drag.
 */
function PositionExits({ p, onSaved }: { p: WalletPosition; onSaved: () => void }) {
  const w = useWallet();
  const { books } = useLab();
  // Paper positions come from the sample strategies, in sample and live mode alike.
  const book = (w.paper ? sampleBooks : books).find((b) => b.id === p.book_id);
  const editable = USER_STOPS_LIVE || w.paper;
  const plan = book ? exitPlan(book) : null;
  const entry = Number(p.entry_price);
  const set: Exits = {
    stop: moveOf(entry, Number(p.stop_price)),
    arm: trailStart(p.trail_trigger_pct, p.trail_armed, plan?.armPct ?? null),
  };
  const [exits, setExits] = useState<Exits>(set);
  const [state, setState] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const changed = exitsChanged(exits, set);

  async function save() {
    if (!w.api || !w.session) return;
    setState({ saving: true, error: null });
    try {
      await w.api.setExits(w.session.token, p.id, exitsBody(exits, set));
      onSaved();
    } catch (e) {
      if (e instanceof WalletApiError && e.status === 401) w.expireSession();
      setState({ saving: false, error: walletErrorText(e) });
    }
  }

  return (
    <div className="lt-detail">
      <StopLadder
        symbol={p.token.symbol}
        entry={entry}
        cost={Number(p.entry_cost_usd)}
        now={Number(p.last_price)}
        high={Number(p.high_price)}
        exits={exits}
        trailPct={plan?.trailPct ?? null}
        trailStop={p.trail_armed && p.trail_price ? Number(p.trail_price) : null}
        onChange={editable ? setExits : undefined}
      />
      {editable ? (
        <>
          {state.error && (
            <p className="lt-callout negative" role="alert">
              <WarningCircleIcon size={18} aria-hidden />
              <span>{state.error}</span>
            </p>
          )}
          <div className="lt-review-actions">
            <button type="button" className="lt-button primary" onClick={save} disabled={!changed || state.saving}>
              <IconSwap show={state.saving ? "busy" : "idle"} icons={{ idle: <CheckIcon size={16} aria-hidden />, busy: <CircleNotchIcon size={16} className="lt-spin" aria-hidden /> }} />
              {state.saving ? "Saving…" : "Save exits"}
            </button>
            <button type="button" className="lt-button" onClick={() => setExits(set)} disabled={!changed || state.saving}>
              Reset
            </button>
          </div>
        </>
      ) : (
        <p className="lt-callout">
          <ShieldCheckIcon size={17} aria-hidden />
          <span>
            The strategy set these exits when the position opened, and they stand. Moving them on a
            real position isn’t available yet. Try it with the paper wallet.
          </span>
        </p>
      )}
    </div>
  );
}
