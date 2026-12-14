"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Position, Signal } from "@lab-contract/api";
import { books as sampleBooks, tokens as sampleTokens, usd as dollars, type BookId } from "@/lib/lab/mock-data";
import { tokenImage } from "@/lib/lab/api";
import { exitPlan } from "@/lib/lab/plan";
import { movePct } from "@/lib/lab/exits";
import {
  PAPER_WALLET,
  REPLAY_STEPS,
  advancePaper,
  keepPaperExits,
  paperResult,
  readPaper,
  replayDay,
  replayPath,
  replayTrail,
  resetPaper,
  setPaperSetup,
  subscribePaper,
  upcomingPaperBuy,
  visibleSignals,
  type PaperState,
} from "@/lib/lab/paper";
import {
  PAPER_ICON,
  answerPaperRequest,
  currentPaperRequest,
  subscribePaperRequest,
  type PaperRequest,
} from "@/lib/lab/paper-wallet";
import { Sparkline, Waterfall } from "./charts";
import { useLab, useShell } from "./context";
import { PassedChecks, SignalTimer } from "./SignalParts";
import { ExitPlan, SERIES_CLASS, SERIES_SEED } from "./Strategies";
import { Change, CornerMosaic, FallbackMark, IconSwap, SidePanel, Solana, Tag, TokenMark, useNow, useSheetHold, useSheetSlot } from "./ui";
import { useWallet } from "./wallet-context";
import {
  ArrowRightIcon,
  ArrowCounterClockwiseIcon,
  CheckIcon,
  CircleNotchIcon,
  CompassIcon,
  NotebookIcon,
  PenNibIcon,
  PlusIcon,
  ShieldCheckIcon,
  SignatureIcon,
  SwapIcon,
  WalletIcon,
  XIcon,
} from "./icons";

const ACTIVE = new Set<Signal["status"]>(["pending", "prepared"]);

/** The paper wallet's state on this device, kept in step with every change. */
export function usePaper(): PaperState | null {
  return useSyncExternalStore(subscribePaper, readPaper, () => null);
}

function PaperMark({ size = 32 }: { size?: number }) {
  // A data URI drawn here, so next/image has nothing to optimise.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="lt-paper-mark" src={PAPER_ICON} alt="" width={size} height={size} />;
}

const PROMISES = [
  { icon: SwapIcon, text: "The same screens and steps as with your own wallet." },
  { icon: NotebookIcon, text: "Paper money. Nothing is sent, so there’s nothing to lose." },
  { icon: WalletIcon, text: "Connect your own wallet whenever you’re ready." },
];

/** What the setup walks through, in the order a real wallet does it. */
const STEP_NAMES = ["Connect", "Sign in", "Follow", "First buy", "Exits", "The sale"] as const;

/**
 * Said before anything starts: the paper setup is the wallet experience
 * itself, step for step, with paper money.
 */
export function PaperPromise({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: () => void }) {
  return (
    <SidePanel open={open} onClose={onClose} icon={NotebookIcon} title="Try it with a paper wallet">
      <div className="lt-paper-promise">
        <PaperMark size={44} />
        <p className="lt-paper-lead">
          Everything works the way it will with your wallet. <strong>The money is paper.</strong>
        </p>
        <ol className="lt-paper-route" aria-label="The steps you’ll take">
          {STEP_NAMES.map((name, i) => (
            <li key={name}>
              <i aria-hidden>{i + 1}</i>
              {name}
            </li>
          ))}
        </ol>
        <ul className="lt-safety">
          {PROMISES.map(({ icon: PromiseIcon, text }) => (
            <li key={text}>
              <PromiseIcon size={18} aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <div className="lt-paper-actions">
          <button type="button" className="lt-button primary large" onClick={onStart}>
            Start paper setup <ArrowRightIcon size={17} aria-hidden />
          </button>
          <button type="button" className="lt-button ghost large" onClick={onClose}>
            Just look around
          </button>
        </div>
        <p className="lt-paper-note">About two minutes. Sample tokens and simulated prices, kept on this device.</p>
      </div>
    </SidePanel>
  );
}

/** On the Trade page before a wallet is connected: the way in for anyone without one. */
export function PaperStart() {
  const w = useWallet();
  const { startPaper } = useShell();
  return (
    <section className="lt-panel lt-paper-start">
      <CornerMosaic seed={11} cols={16} rows={9} />
      <PaperMark size={40} />
      <div>
        <h2>Try it with a paper wallet</h2>
        <p>
          Connect, sign in, follow a strategy, approve a buy, set its exits and sign the sale: the same steps as with
          your wallet. The money is paper, so there’s nothing to lose.
        </p>
      </div>
      <button
        type="button"
        className="lt-button primary"
        onClick={async () => {
          if (w.account && !w.paper) await w.disconnect();
          startPaper();
        }}
      >
        Start paper setup <ArrowRightIcon size={16} aria-hidden />
      </button>
    </section>
  );
}

/** How long the tick shows after a "yes", before the wallet's view goes. */
const APPROVED_MS = 260;

type Shown = { request: PaperRequest; home: HTMLElement | null; approved: boolean };

/**
 * The paper wallet asking. A real wallet shows what it's about to approve in
 * its own window; the paper wallet shows the same here, and waits for you.
 * There is one surface at a time: when a sheet is open (the wallet list, a
 * signal's review) the request takes that sheet over; with no sheet open it
 * is a popup of its own.
 */
export function PaperWalletPrompt() {
  const request = useSyncExternalStore(subscribePaperRequest, currentPaperRequest, () => null);
  const sheet = useSheetSlot();
  const titleId = useId();
  const approve = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  // A new request shows where it arrived: in the open sheet, or on its own.
  if (request && shown?.request !== request) setShown({ request, home: sheet, approved: false });
  // Answered "no": it goes at once. Answered "yes": the tick shows first.
  else if (!request && shown && !shown.approved) setShown(null);

  // Its sheet went from under an open request: that is a "no", as closing a wallet's window is.
  const lost = !!shown && !shown.approved && shown.home !== null && sheet !== shown.home;
  useEffect(() => {
    if (lost) answerPaperRequest(false);
  }, [lost]);
  useSheetHold(shown && !lost ? shown.home : null);

  const approved = shown?.approved ?? false;
  useEffect(() => {
    if (!approved) return;
    const timer = window.setTimeout(() => setShown((s) => (s?.approved ? null : s)), APPROVED_MS);
    return () => window.clearTimeout(timer);
  }, [approved]);

  // While it waits for an answer: focus on "yes", Escape is "no".
  const waiting = shown && !shown.approved && !lost ? shown.request : null;
  useEffect(() => {
    if (!waiting) return;
    const before = document.activeElement;
    approve.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && answerPaperRequest(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [waiting]);

  if (!shown || lost) return null;
  const { request: asked, home } = shown;
  const copy =
    asked.kind === "connect"
      ? { title: "Connect to Proteus?", go: "Connect", done: "Connected", no: "Cancel" }
      : asked.kind === "message"
        ? { title: "Sign this message?", go: "Sign", done: "Signed", no: "Cancel" }
        : { title: "Approve this swap?", go: "Approve", done: "Approved", no: "Reject" };
  const card = (
    <div className={`lt-paper-prompt${home ? " in-sheet" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header>
        <PaperMark size={home ? 28 : 24} />
        <span>{PAPER_WALLET}</span>
        {/* Rendered only on the client, once a request is open. */}
        <small className="lt-num">{window.location.host}</small>
      </header>
      <h2 id={titleId}>{copy.title}</h2>
      {asked.kind === "connect" ? (
        <p>
          Proteus will see your paper address, <span className="lt-num">{asked.address.slice(0, 4)}…{asked.address.slice(-4)}</span>.
          It can’t move anything without asking you first.
        </p>
      ) : asked.kind === "message" ? (
        <>
          <pre className="lt-paper-message">{asked.text}</pre>
          <p>Signing proves the address is yours. It isn’t a transaction and costs nothing.</p>
        </>
      ) : (
        <>
          <dl className="lt-paper-swap">
            <div>
              <dt>You send</dt>
              <dd className="lt-num">{asked.send}</dd>
            </div>
            <div>
              <dt>You receive about</dt>
              <dd className="lt-num">{asked.receive}</dd>
            </div>
            <div>
              <dt>Network</dt>
              <dd>Paper: nothing is sent</dd>
            </div>
          </dl>
          <p>
            With your own wallet this is one <Solana /> transaction with a small network fee, signed only by you.
          </p>
        </>
      )}
      <footer inert={approved}>
        <button type="button" className="lt-button" onClick={() => answerPaperRequest(false)}>
          {copy.no}
        </button>
        <button
          ref={approve}
          type="button"
          className="lt-button primary"
          onClick={() => {
            setShown({ ...shown, approved: true });
            answerPaperRequest(true);
          }}
        >
          {approved ? (
            <>
              <CheckIcon className="lt-paper-tick" size={16} weight="bold" aria-hidden /> {copy.done}
            </>
          ) : (
            copy.go
          )}
        </button>
      </footer>
      <p className="lt-paper-prompt-note">A real wallet asks the same before anything happens.</p>
    </div>
  );
  return home ? createPortal(card, home) : <div className="lt-paper-prompt-root">{card}</div>;
}

type Step = { name: (typeof STEP_NAMES)[number]; done: boolean };

/**
 * The guided setup on the Trade desk: six steps, each done in the real
 * screens, with the current step's next move beside them. It ends with the
 * whole loop's result and the way to a real wallet.
 */
export function PaperSetup({
  onReview,
  onExits,
}: {
  onReview?: (signal: Signal) => void;
  onExits?: (position: Position) => void;
}) {
  const w = useWallet();
  const { openWallet } = useShell();
  const paper = usePaper();
  const now = useNow();
  if (!paper) return null;
  const on = w.paper;
  const mine = on ? paper.positions : [];
  const latest = mine[0] ?? null;
  const closed = mine.find((p) => p.status === "closed") ?? null;
  // A paper position after the first loop: its days still play out here.
  const later = closed ? (mine.find((p) => p.status !== "closed") ?? null) : null;
  if (!paper.setup)
    return later ? (
      <section className="lt-panel lt-paper-setup" aria-label={`Paper position: ${later.token.symbol}`}>
        <CornerMosaic seed={5} cols={16} rows={9} />
        <div className="lt-paper-now">
          <Replay position={later} paper={paper} sell={waitingFor(later)} onReview={onReview} />
        </div>
      </section>
    ) : null;
  const steps: Step[] = [
    { name: "Connect", done: on && !!w.account },
    { name: "Sign in", done: on && !!w.session },
    { name: "Follow", done: on && (w.following?.length ?? 0) > 0 },
    { name: "First buy", done: mine.length > 0 },
    { name: "Exits", done: paper.exitsSet || (!!latest && (paper.steps[latest.id] ?? 0) > 0) || !!closed },
    { name: "The sale", done: !!closed },
  ];
  const current = steps.findIndex((s) => !s.done);
  const waiting = (side: Signal["side"]) => open().find((x) => x.side === side) ?? null;

  return (
    <section className="lt-panel lt-paper-setup" aria-label="Paper setup">
      <CornerMosaic seed={5} cols={16} rows={9} />
      <header>
        <PaperMark size={28} />
        <div>
          <strong>Paper setup</strong>
          <small>{current === -1 ? "Done" : `Step ${current + 1} of ${steps.length}`} · the same steps as your wallet, with paper money</small>
        </div>
        <button type="button" className="lt-icon-button" aria-label="Close paper setup" onClick={() => setPaperSetup(false)}>
          <XIcon size={16} aria-hidden />
        </button>
      </header>
      <div className="lt-paper-setup-body">
        <ol className="lt-paper-steps">
          {steps.map((s, i) => (
            <li key={s.name} className={s.done ? "done" : i === current ? "current" : ""} aria-current={i === current ? "step" : undefined}>
              <i aria-hidden>
                <IconSwap show={s.done ? "done" : "step"} icons={{ step: i + 1, done: <CheckIcon size={12} weight="bold" /> }} />
              </i>
              {s.name}
            </li>
          ))}
        </ol>
        <div className="lt-paper-now" aria-live="polite">
          {current === 0 && (
            <Now
              title="Connect the paper wallet"
              text="It’s first in the wallet list, where Phantom or Solflare would be. Connecting shares only its paper address."
            >
              <button type="button" className="lt-button primary" onClick={() => openWallet()}>
                <WalletIcon size={17} aria-hidden /> Choose a wallet
              </button>
            </Now>
          )}
          {current === 1 && (
            <Now title="Sign in" text="Your wallet signs a short message to prove the address is yours. No transaction, no fee.">
              <button type="button" className="lt-button primary" onClick={() => w.signIn()} disabled={w.busy === "signing-in"}>
                <SignatureIcon size={17} aria-hidden />
                {w.busy === "signing-in" ? "Approve in your wallet…" : "Sign in with wallet"}
              </button>
            </Now>
          )}
          {current === 2 && (
            <Now title="Follow a strategy" text="Pick the rules you trust. When it wants to trade, the signal comes to you.">
              <PickStrategy />
            </Now>
          )}
          {current === 3 &&
            (() => {
              const buy = waiting("buy");
              const upcoming = w.following?.[0] ? upcomingPaperBuy(w.following[0], now) : null;
              return buy ? (
                <Now title={`Your first signal: buy ${buy.token.symbol}`} text="Review it, get the quote, then sign. The paper wallet shows what you’re approving.">
                  <FoundToken signal={buy} now={now} />
                  <button type="button" className="lt-button primary" onClick={() => onReview?.(buy)}>
                    <PenNibIcon size={17} aria-hidden /> Review the signal
                  </button>
                </Now>
              ) : (
                <Now title="Waiting for a signal" text="Your strategy sends its buy in a few seconds. It shows on the desk below too.">
                  <div className="lt-paper-found-slot">
                    {upcoming && <FoundToken signal={upcoming} now={now} ghost />}
                    <Analysing />
                  </div>
                  <button type="button" className="lt-button primary" disabled>
                    <PenNibIcon size={17} aria-hidden /> Review the signal
                  </button>
                </Now>
              );
            })()}
          {current === 4 && latest && (
            <Now
              title="Set your exits"
              text="Drag the stop-loss, and where the trailing stop starts, on your position. Or keep the strategy’s."
            >
              <button type="button" className="lt-button primary" onClick={() => onExits?.(latest)}>
                <ShieldCheckIcon size={17} aria-hidden /> Set exits
              </button>
              <button type="button" className="lt-button ghost" onClick={() => keepPaperExits()}>
                Keep the strategy’s
              </button>
            </Now>
          )}
          {current === 5 && latest && <Replay position={latest} paper={paper} sell={waiting("sell")} onReview={onReview} />}
          {current === -1 && later && <Replay position={later} paper={paper} sell={waitingFor(later)} onReview={onReview} />}
          {current === -1 && closed && !later && <Finish position={closed} paper={paper} />}
        </div>
      </div>
    </section>
  );

  /** Signals open now: sent, not yet answered, and inside their window. */
  function open() {
    if (!on || !now || !paper) return [];
    return visibleSignals(paper, now).filter((x) => ACTIVE.has(x.status) && Date.parse(x.expires_at) > now);
  }
  function waitingFor(p: Position) {
    return open().find((x) => x.side === "sell" && x.position_id === p.id) ?? null;
  }
}

/**
 * The Follow step: each strategy as a card in its own colour, with what it
 * looks for, the Lab's paper record so far, its exits on one scale, and its
 * own button to follow it.
 */
function PickStrategy() {
  const w = useWallet();
  const { scorecard, equityPoints, status } = useLab();
  const [picking, setPicking] = useState<BookId | null>(null);
  return (
    <ul className="lt-paper-books">
      {sampleBooks.map((b) => {
        const s = scorecard(b.id);
        return (
          <li key={b.id} className={`lt-paper-book ${SERIES_CLASS[b.id]}`}>
            <CornerMosaic seed={SERIES_SEED[b.id]} cols={14} rows={8} />
            <header>
              <strong>{b.name}</strong>
              <Tag tone={b.id === "trending-control" ? "neutral" : "brand"}>{b.kind}</Tag>
            </header>
            <p>{b.description}</p>
            <div className="lt-paper-book-record">
              <span>
                <Change value={s.pot ? (s.net / s.pot) * 100 : 0} percent />
                <small>Lab paper record, after costs</small>
              </span>
              <Sparkline
                points={equityPoints(b.id)}
                width={96}
                height={28}
                label={`${b.name}: the Lab's paper equity`}
                live={status === "live"}
              />
            </div>
            <ExitPlan book={b} />
            <button
              type="button"
              className="lt-button"
              onClick={async () => {
                setPicking(b.id);
                await w.setFollowing(b.id, true);
                setPicking(null);
              }}
              disabled={w.following === null || picking !== null}
            >
              {picking === b.id ? (
                <>
                  <CircleNotchIcon size={16} className="lt-spin" aria-hidden /> Following…
                </>
              ) : (
                <>
                  <PlusIcon size={16} aria-hidden /> Follow {b.name}
                </>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The sample tokens, each once: never live ones, whose names the Lab doesn't vet. */
const COINS = [...new Set(sampleTokens.map((t) => t.symbol))];
/** One loop of the strip: the coins three times over, wider than any card. */
const LOOP = [...COINS, ...COINS, ...COINS];

/**
 * While the strategy looks for its first buy: coins slide across the card and
 * through a lens that shows each one larger, as if it were checked against the
 * rules, until one passes and the signal comes. The strip holds the loop twice
 * and moves by one loop, so it never shows a seam.
 */
function Analysing() {
  const strip = (
    <span className="lt-paper-scan-row">
      {[...LOOP, ...LOOP].map((symbol, i) => (
        <FallbackMark key={i} symbol={symbol} className="lt-mark lt-paper-coin" />
      ))}
    </span>
  );
  return (
    <div className="lt-paper-scan" role="status">
      <div className="lt-paper-scan-track" aria-hidden>
        {strip}
        <span className="lt-paper-scan-lens">
          <span className="lt-paper-scan-zoom">{strip}</span>
        </span>
      </div>
      <span className="lt-paper-wait">Analysing tokens…</span>
    </div>
  );
}

/**
 * The token the strategy found, as a card: what its row on the desk shows. The
 * coin settles from the lens's size, as if it just came out of the scan. While
 * the scan runs, an unseen copy of the card that's coming holds its place, so
 * the setup keeps its height when the signal arrives.
 */
function FoundToken({ signal, now, ghost = false }: { signal: Signal; now: number; ghost?: boolean }) {
  const name = sampleTokens.find((t) => t.symbol === signal.token.symbol)?.name;
  const book = sampleBooks.find((b) => b.id === signal.book_id);
  return (
    <div className={`lt-paper-found${ghost ? " ghost" : ""}`} aria-hidden={ghost || undefined} inert={ghost}>
      <TokenMark symbol={signal.token.symbol} image={tokenImage(signal.token.image_url)} size={48} />
      <div className="lt-paper-found-name">
        <strong>{signal.token.symbol}</strong>
        <small>
          {name ? `${name} · ` : ""}from {book?.name ?? signal.book_id}
        </small>
      </div>
      <dl className="lt-paper-found-facts">
        <div>
          <dt>Buy</dt>
          <dd className="lt-num">{signal.notional_usd ? dollars(Number(signal.notional_usd)) : "Whole position"}</dd>
        </div>
        <div>
          <dt>Open for</dt>
          <dd>
            <SignalTimer signal={signal} now={now} note={null} />
          </dd>
        </div>
      </dl>
      <p className="lt-paper-found-why">
        <ShieldCheckIcon size={15} weight="fill" aria-hidden />
        <span>{signal.reason}</span>
      </p>
      <PassedChecks />
    </div>
  );
}

function Now({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <>
      <strong className="lt-paper-now-title">{title}</strong>
      <p>{text}</p>
      <div className="lt-paper-now-actions">{children}</div>
    </>
  );
}

const REASON: Record<string, string> = {
  TRAIL: "The trailing stop fired",
  STOP: "The stop-loss fired",
  TIME: "The time limit came",
};

/**
 * The fast-forward: the position's days play out in seconds. The price line
 * draws itself, the trail starts once the price reaches its line and then
 * follows the high, and the first exit to fire sends a sell signal.
 */
function Replay({
  position: p,
  paper,
  sell,
  onReview,
}: {
  position: Position;
  paper: PaperState;
  sell: Signal | null;
  onReview?: (signal: Signal) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const open = p.status === "open";
  useEffect(() => {
    if (!playing || !open) return;
    const id = window.setInterval(() => {
      if (!advancePaper(p.id)) setPlaying(false);
    }, 260);
    return () => window.clearInterval(id);
  }, [playing, open, p.id]);

  const book = sampleBooks.find((b) => b.id === p.book_id);
  const plan = book ? exitPlan(book) : null;
  const entry = Number(p.entry_price);
  const step = paper.steps[p.id] ?? 0;
  const path = replayPath(p.id).slice(0, step + 1);
  const stopMove = (Number(p.stop_price) / entry - 1) * 100;
  const arm = p.trail_trigger_pct === null ? null : Number(p.trail_trigger_pct) || null;
  const trail = replayTrail(path, arm, plan?.trailPct ?? null);
  const armed = trail.some((v) => v !== null);
  const days = book?.holdDays ?? 7;
  const day = replayDay(paper, p);
  const exit = paper.exits[p.id];

  const W = 560;
  const H = 150;
  // Room above the path's high (about +27%) and under its low, so the line never touches an edge.
  const lo = Math.min(-22, stopMove - 4);
  const hi = Math.max(34, (arm ?? 0) + 4);
  const x = (i: number) => (i / REPLAY_STEPS) * W;
  const y = (m: number) => H - ((m - lo) / (hi - lo)) * H;
  const line = (values: (number | null)[]) =>
    values
      .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
      .filter(Boolean)
      .join(" ");

  return (
    <>
      <strong className="lt-paper-now-title">
        {open ? "Fast-forward and sell" : exit ? `${REASON[exit.reason]}: sign the sale` : "Sold"}
      </strong>
      <p>
        {open
          ? `${p.token.symbol}’s next ${days} days play out in seconds, on a simulated price. Watch the exits work.`
          : "The strategy sent a sell signal, as it would to your wallet. Review it and sign."}
      </p>
      <figure className="lt-paper-replay">
        <figcaption className="lt-num">
          Day {day.toFixed(1)} of {days}
        </figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Simulated price of ${p.token.symbol}, day ${day.toFixed(1)} of ${days}`}>
          <line className="entry" x1="0" x2={W} y1={y(0)} y2={y(0)} />
          <line className="stop" x1="0" x2={W} y1={y(stopMove)} y2={y(stopMove)} />
          {arm !== null && !armed && <line className="arm" x1="0" x2={W} y1={y(arm)} y2={y(arm)} />}
          {trail.some((v) => v !== null) && <polyline className="trail" points={line(trail)} />}
          <polyline className="price" points={line(path)} />
          {exit && <circle className="exit" cx={x(path.length - 1)} cy={y((exit.price / entry - 1) * 100)} r="5" />}
        </svg>
        <ul className="lt-paper-legend">
          <li className="stop">Stop {movePct(stopMove)}</li>
          {arm !== null && plan?.trailPct != null && (
            <li className="trail">
              Trail {plan.trailPct}% under the high, from {movePct(arm)}
            </li>
          )}
          <li className="price">Price, simulated</li>
        </ul>
      </figure>
      <div className="lt-paper-now-actions">
        {open ? (
          <button type="button" className="lt-button primary" onClick={() => setPlaying((v) => !v)}>
            {playing ? "Pause" : step ? "Keep going" : "Fast-forward"}
          </button>
        ) : sell ? (
          <button type="button" className="lt-button primary" onClick={() => onReview?.(sell)}>
            <PenNibIcon size={17} aria-hidden /> Review the sell
          </button>
        ) : (
          <span className="lt-paper-wait">
            <CircleNotchIcon size={16} className="lt-spin" aria-hidden /> The sell signal is on its way…
          </span>
        )}
      </div>
    </>
  );
}

/** The whole loop's result, and the way to the real thing. */
function Finish({ position: p, paper }: { position: Position; paper: PaperState }) {
  const w = useWallet();
  const { openWallet, startTour } = useShell();
  const result = paperResult(paper, p);
  const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;
  return (
    <>
      <strong className="lt-paper-now-title">That’s the whole loop</strong>
      <p>
        The {p.token.symbol} trade {result && result.net < 0 ? "lost" : "made"} {result ? usd(Math.abs(result.net)) : ""} after fees and
        price impact. With your own wallet these are the same steps, as real swaps on <Solana />. Next, a quick tour of the
        rest, one feature at a time.
      </p>
      {result && (
        <Waterfall
          label={`Before costs ${usd(result.before)}, minus ${usd(result.fees)} fees and ${usd(result.impact)} price impact, leaves ${usd(result.net)}`}
          start={{ label: "Before costs", value: result.before }}
          costs={[
            { label: "Fees", value: result.fees },
            { label: "Price impact", value: result.impact },
          ]}
        />
      )}
      <div className="lt-paper-now-actions">
        <button
          type="button"
          className="lt-button primary"
          onClick={() => {
            setPaperSetup(false);
            startTour();
          }}
        >
          <CompassIcon size={17} aria-hidden /> Take the quick tour
        </button>
        <button
          type="button"
          className="lt-button"
          onClick={async () => {
            setPaperSetup(false);
            await w.disconnect();
            openWallet();
          }}
        >
          <WalletIcon size={17} aria-hidden /> Connect my wallet
        </button>
        <button
          type="button"
          className="lt-button"
          onClick={async () => {
            await w.disconnect();
            resetPaper();
          }}
        >
          <ArrowCounterClockwiseIcon size={16} aria-hidden /> Start over
        </button>
      </div>
    </>
  );
}
