"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { CoinGeckoMark } from "@/components/CoinGeckoMark";
import { wrapTab } from "@/lib/lab/focus";
import {
  BACKDROP_COINS,
  beginCopy,
  coinLogo,
  INTRO_STEPS,
  introFacts,
  trailWords,
  type BackdropCoin,
  type IntroFacts,
} from "@/lib/lab/intro";
import { usd } from "@/lib/lab/mock-data";
import { SCREEN_CHECKS } from "@/lib/lab/plan";
import { Waterfall } from "./charts";
import { useLab } from "./context";
import { CHECK_ICONS } from "./check-icons";
import { CornerMosaic, FallbackMark, RichText, Solana, TradeArrow, type Icon } from "./ui";
import { ArrowCounterClockwiseIcon, CaretLeftIcon, CaretRightIcon, CheckIcon, CoinsIcon, SealCheckIcon, ShieldCheckIcon, SignatureIcon, StrategyIcon, TrafficSignalIcon, UserCircleIcon, WalletIcon } from "./icons";

/** How the tour ended: closed, the wallet button, or the main button, which offers the paper setup. */
export type IntroChoice = "explore" | "wallet" | "paper";

const WHERE_ICONS: Record<string, Icon> = {
  Screener: ShieldCheckIcon,
  Positions: CoinsIcon,
  Strategies: StrategyIcon,
  Proofs: SealCheckIcon,
};
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

/**
 * The welcome tour. Server-rendered at step one and shown before the first
 * paint when the visitor hasn't seen it (see INTRO_SCRIPT); after hydration
 * the shell decides whether it stays open.
 */
export function Intro({ open, onDone }: { open: boolean; onDone: (choice: IntroChoice) => void }) {
  const lab = useLab();
  const facts = introFacts(lab);
  const [step, setStep] = useState(0);
  const last = INTRO_STEPS.length - 1;
  const current = INTRO_STEPS[step];
  const begin = beginCopy(lab.status);
  // Steps 1 to 3 carry their card's illustration from the welcome deck.
  const illo = DECK.find((d) => d.tone === current.id);
  const rootRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Move focus to each step's heading, so keyboard and screen-reader users
  // start from the new words.
  useEffect(() => {
    if (open) titleRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  const go = (to: number) => setStep(Math.max(0, Math.min(last, to)));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onDone("explore");
    } else if (e.key === "ArrowRight" && step < last) {
      go(step + 1);
    } else if (e.key === "ArrowLeft" && step > 0) {
      go(step - 1);
    } else if (e.key === "Tab" && rootRef.current) {
      const items = [...rootRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = document.activeElement;
      const next = wrapTab(items, active instanceof HTMLElement && items.includes(active) ? active : null, e.shiftKey);
      if (next) {
        e.preventDefault();
        next.focus();
      }
    }
  };

  return (
    <div
      ref={rootRef}
      className="lt-intro"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lt-intro-title"
      onKeyDown={onKeyDown}
    >
      <Backdrop />
      <a className="lt-intro-credit" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer">
        <CoinGeckoMark />
        Data by CoinGecko API
      </a>
      <div className="lt-intro-card" data-step={current.id}>
        <header className="lt-intro-top">
          <span className="lt-intro-brand">
            <Image src="/brand/tokenedge.svg" width={22} height={22} alt="" />
            Proteus
          </span>
          {step < last && (
            <button type="button" className="lt-intro-skip" onClick={() => onDone("explore")}>
              Skip tour
            </button>
          )}
        </header>

        <div className="lt-intro-body" key={current.id}>
          <div className="lt-intro-copy">
            {illo && (
              <span className="lt-intro-illo" data-tone={illo.tone} aria-hidden>
                <Image src={illo.art.src} width={illo.art.width} height={illo.art.height} sizes="150px" alt="" />
              </span>
            )}
            {current.eyebrow && (
              <p className="lt-intro-eyebrow">
                {current.eyebrow}
                {current.badge && <span className="lt-intro-badge">{current.badge}</span>}
              </p>
            )}
            <h2 id="lt-intro-title" ref={titleRef} tabIndex={-1}>
              <RichText text={current.title} />
            </h2>
            {(current.id === "begin" ? begin.text : current.text) && (
              <p className="lt-intro-text">
                <RichText text={current.id === "begin" ? begin.text : current.text} />
              </p>
            )}
            {current.where && (
              <p className="lt-intro-where">
                <span>In the app</span>
                {/* Each chip opens its page and ends the tour, which Guide can replay. */}
                {current.where.map(({ label, href }) => {
                  const WhereIcon = WHERE_ICONS[label];
                  return (
                    <Link key={label} href={href} className="lt-intro-chip" onClick={() => onDone("explore")}>
                      {WhereIcon && <WhereIcon size={14} aria-hidden />}
                      {label}
                      <CaretRightIcon className="lt-intro-chip-go" size={12} weight="bold" aria-hidden />
                    </Link>
                  );
                })}
              </p>
            )}
          </div>
          <div className="lt-intro-visual" data-tone={illo?.tone}>
            {/* The step's colour as a mosaic in the panel's corner, as on its deck card. */}
            {illo && <CornerMosaic seed={illo.step} cols={18} rows={12} />}
            <StepVisual
              id={current.id}
              facts={facts}
              live={lab.status !== "sample"}
              begin={begin}
              onPick={go}
            />
          </div>
        </div>

        <footer className="lt-intro-foot">
          <div className="lt-intro-steps">
            <ol className="lt-intro-progress" aria-label="Tour steps">
              {INTRO_STEPS.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-label={`Step ${i + 1} of ${INTRO_STEPS.length}: ${s.label}`}
                    aria-current={i === step ? "step" : undefined}
                    data-state={i < step ? "done" : i === step ? "current" : undefined}
                    onClick={() => go(i)}
                  />
                </li>
              ))}
            </ol>
          </div>
          <div className="lt-intro-actions">
            {step > 0 && (
              <button type="button" className="lt-button ghost large" onClick={() => go(step - 1)}>
                <CaretLeftIcon size={16} weight="bold" aria-hidden /> Back
              </button>
            )}
            {step < last && (
              <button type="button" className="lt-button primary large" onClick={() => go(step + 1)}>
                {step === 0 ? "Show me how" : "Next"} <CaretRightIcon size={16} weight="bold" aria-hidden />
              </button>
            )}
          </div>
          {/* On phones Skip tour sits here, under the way forward, instead of in the header. */}
          {step < last && (
            <button type="button" className="lt-intro-skip foot" onClick={() => onDone("explore")}>
              Skip tour
            </button>
          )}
          {step === last && (
            <div className="lt-intro-choices">
              <button type="button" className="lt-button large" onClick={() => onDone("wallet")}>
                <WalletIcon size={17} /> {begin.wallet}
              </button>
              <button type="button" className="lt-button primary large" onClick={() => onDone("paper")}>
                {begin.explore} <CaretRightIcon size={16} weight="bold" aria-hidden />
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}

/**
 * Popular Solana coins, scattered out of focus behind the card. Hover one to
 * bring it into focus and see its name. Decoration only: it says nothing
 * about whether the Lab trades them.
 */
function Backdrop() {
  return (
    <div className="lt-bokeh" aria-hidden>
      {BACKDROP_COINS.map((coin, i) => {
        const style = {
          left: `${coin.x}%`,
          top: `${coin.y}%`,
          "--ring": coin.color,
          "--delay": `-${((i * 1.31) % 14).toFixed(2)}s`,
        } as CSSProperties;
        return (
          <span
            key={coin.symbol}
            className="lt-bokeh-token"
            data-size={coin.size}
            data-flip={coin.y > 50 || undefined}
            data-edge={coin.x < 15 ? "start" : coin.x > 85 ? "end" : undefined}
            style={style}
          >
            <CoinMark coin={coin} />
            <span className="lt-bokeh-label">
              <strong>{coin.symbol}</strong> {coin.name}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function CoinMark({ coin }: { coin: BackdropCoin }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FallbackMark symbol={coin.symbol} className="lt-bokeh-mark" />;
  return (
    // A fixed set of CoinGecko logos, like the token logos TokenMark loads.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="lt-bokeh-mark"
      src={coinLogo(coin)}
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function StepVisual({
  id,
  facts,
  live,
  begin,
  onPick,
}: {
  id: string;
  facts: IntroFacts;
  live: boolean;
  begin: { approve: string; points: string[] };
  onPick: (step: number) => void;
}) {
  switch (id) {
    case "welcome":
      return <TourDeck facts={facts} onPick={onPick} />;
    case "buy":
      return <BuyVisual facts={facts} live={live} />;
    case "sell":
      return <SellVisual facts={facts} />;
    case "proof":
      return <ProofVisual facts={facts} />;
    default:
      return <BeginVisual approve={begin.approve} points={begin.points} book={facts.exits?.book ?? null} />;
  }
}

/** Each card's illustration, from the team's set: a checklist, a hand pointing the way out, a balance. */
const DECK = [
  { step: 1, tone: "buy", art: { src: "/art/checklist.png", width: 535, height: 640 }, title: "When to buy", text: "Six safety checks" },
  { step: 2, tone: "sell", art: { src: "/art/pointing-hand.png", width: 640, height: 421 }, title: "When to sell", text: "Exit set before buying" },
  { step: 3, tone: "proof", art: { src: "/art/seesaw.svg", width: 183, height: 126 }, title: "The proof", text: "Results after costs" },
] as const;

/** The three parts as a deck that slides a new card to the front every few seconds. */
function TourDeck({ facts, onPick }: { facts: IntroFacts; onPick: (step: number) => void }) {
  const reduced = useReducedMotion();
  const [front, setFront] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (reduced || paused) return;
    const id = window.setInterval(() => setFront((f) => (f + 1) % DECK.length), 3200);
    return () => window.clearInterval(id);
  }, [reduced, paused]);
  const onBlur = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
  };

  return (
    <ol
      className="lt-deck"
      aria-label="What the tour covers"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={onBlur}
    >
      {DECK.map(({ step, tone, art, title, text }, i) => (
        <li key={tone} className="lt-deck-card" data-tone={tone} data-pos={(i - front + DECK.length) % DECK.length}>
          <button type="button" onClick={() => onPick(step)} aria-label={`${title}: ${text}. Open step ${step}.`}>
            <CornerMosaic seed={step} cols={18} rows={12} />
            <span className="lt-deck-head">
              <Image className="lt-deck-illo" src={art.src} width={art.width} height={art.height} sizes="140px" alt="" />
            </span>
            <span className="lt-deck-num lt-num">Step {step}</span>
            <strong>{title}</strong>
            <span className="lt-deck-text">{text}</span>
            <span className="lt-deck-art">
              <DeckArt tone={tone} facts={facts} />
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * A small chart of each part, from the same figures its step shows: the six
 * checks and how many tokens passed them, the three exits on a price line,
 * and how much of the gain was kept after costs.
 */
function DeckArt({ tone, facts }: { tone: (typeof DECK)[number]["tone"]; facts: IntroFacts }) {
  if (tone === "buy") return <DeckChecks />;
  if (tone === "sell") return <DeckExits facts={facts} />;
  return <DeckKept facts={facts} />;
}

/**
 * Each check as its own glyph. When the card comes to the front they pass
 * one by one, turning green, and then Buy turns green: a token is bought
 * only once all six pass. (The CSS runs it; `--i` orders the ticks.)
 */
function DeckChecks() {
  return (
    <span className="lt-deck-buy">
      <span className="lt-deck-checks">
        {SCREEN_CHECKS.map(({ key }, i) => {
          const CheckGlyph = CHECK_ICONS[key];
          return (
            <span key={key} style={{ "--i": i } as CSSProperties}>
              <CheckGlyph size={15} aria-hidden />
            </span>
          );
        })}
      </span>
      <span className="lt-deck-go" aria-hidden>
        <TradeArrow side="buy" />
        Buy
      </span>
    </span>
  );
}

/** The price rises, the trailing stop follows it, and the trade sells on the way down, above the stop-loss and before the time limit. */
function DeckExits({ facts }: { facts: IntroFacts }) {
  const e = facts.exits;
  return (
    <svg className="lt-deck-line" viewBox="0 0 270 66" aria-hidden>
      <line className="limit" x1="232" y1="12" x2="232" y2="62" />
      <text className="label limit" x="238" y="20">
        {e ? `${e.holdDays}d` : "Time"}
      </text>
      <line className="stop" x1="2" y1="58" x2="232" y2="58" />
      <text className="label stop" x="238" y="61">
        {e ? `−${e.stopPct}%` : "Stop"}
      </text>
      <polyline className="after" points="176,26 196,40 214,50" />
      <polyline className="price" points="4,50 24,44 40,48 62,36 84,32 106,22 128,14 150,8 176,26" />
      <polyline className="trail" points="86,46 106,36 128,28 150,22 176,22 176,26" />
      <circle cx="176" cy="26" r="4.5" />
      <text className="label sold" x="186" y="20">
        Sold
      </text>
    </svg>
  );
}

/** What the gain before costs became: the part kept, then fees and price impact. */
function DeckKept({ facts }: { facts: IntroFacts }) {
  const b = facts.bridge;
  if (!b)
    return (
      <span className="lt-deck-kept">
        <span>
          Saved on <Solana /> daily
        </span>
      </span>
    );
  // The split only reads as parts of a whole when there was a gain to share.
  const split = b.before > 0 && b.net >= 0;
  return (
    <span className="lt-deck-kept">
      <span className="lt-deck-kept-head">
        <span className="lt-num">{usd(b.net)}</span>
        {split ? <>kept of {usd(b.before)}</> : "after costs"}
      </span>
      {split && (
        <>
          <span className="lt-deck-split">
            <i className="kept" style={{ flexGrow: b.net }} />
            <i className="fees" style={{ flexGrow: b.fees }} />
            <i className="impact" style={{ flexGrow: b.impact }} />
          </span>
          <span className="lt-deck-legend">
            <span>
              <i className="kept" />
              Kept
            </span>
            <span>
              <i className="fees" />
              Fees
            </span>
            <span>
              <i className="impact" />
              Price impact
            </span>
          </span>
        </>
      )}
    </span>
  );
}

function BuyVisual({ facts, live }: { facts: IntroFacts; live: boolean }) {
  return (
    <div className="lt-intro-buy">
      {facts.screened > 0 && (
        <p className="lt-intro-stat">
          <span className="lt-num">
            {facts.passed} of {facts.screened.toLocaleString("en-US")}
          </span>
          <span>trending tokens passed</span>
        </p>
      )}
      <ul className="lt-intro-checks">
        {SCREEN_CHECKS.map(({ key, label, rule }) => {
          const CheckGlyph = CHECK_ICONS[key];
          return (
            <li key={key} title={rule}>
              <CheckGlyph size={18} aria-hidden />
              <strong>{label}</strong>
            </li>
          );
        })}
      </ul>
      {facts.market && (
        <p className="lt-intro-market" data-tone={facts.market}>
          <TrafficSignalIcon size={17} aria-hidden />
          {facts.market === "rising" ? "Market rising: buying is on" : "Market falling: buying is paused"}
        </p>
      )}
      {live && (
        <p className="lt-intro-source">
          <CoinGeckoMark size={14} />
          Data by CoinGecko API
        </p>
      )}
    </div>
  );
}

function SellVisual({ facts }: { facts: IntroFacts }) {
  const e = facts.exits;
  const trail = e ? trailWords(e.trail) : null;
  return (
    <div className="lt-intro-sell">
      <ExitChart />
      <dl className="lt-intro-exits">
        <div data-tone="stop">
          <dt>Stop-loss</dt>
          <dd className="lt-num">{e ? `−${e.stopPct}%` : "Set"}</dd>
        </div>
        <div data-tone="trail">
          <dt>Trailing stop</dt>
          <dd className="lt-num">
            {trail ? trail.below : "Set"}
            {trail?.from && <small>{trail.from}</small>}
          </dd>
        </div>
        <div>
          <dt>Time limit</dt>
          <dd className="lt-num">{e ? `${e.holdDays} days` : "Set"}</dd>
        </div>
      </dl>
      {e && <p className="lt-intro-note">Example: {e.book}</p>}
    </div>
  );
}

/** An illustration, not data: the price rises, the trailing stop follows it up, the trade sells on the way down. */
function ExitChart() {
  return (
    <svg
      className="lt-intro-chart"
      viewBox="0 0 320 150"
      role="img"
      aria-label="The price rises after entry. The trailing stop follows it up, and the trade sells when the price falls back to it, keeping the gain. The stop-loss sits below the entry the whole time."
    >
      <line className="entry" x1="16" y1="100" x2="304" y2="100" />
      <text className="label" x="18" y="113">Entry</text>
      <line className="stop" x1="16" y1="124" x2="304" y2="124" />
      <text className="label stop" x="18" y="140">Stop-loss</text>
      <polyline className="after" points="252,65 272,86 290,104 306,121" />
      <polyline
        className="price"
        points="16,100 40,93 64,104 92,86 118,76 142,62 166,45 190,24 212,38 232,50 252,65"
      />
      <polyline className="trail" points="148,97 166,85 190,65 252,65" />
      <text className="label trail" x="246" y="91" textAnchor="end">Trailing stop</text>
      <circle className="exit" cx="252" cy="65" r="5" />
      <text className="label exit" x="258" y="44">
        <tspan x="258">Sold here,</tspan>
        <tspan x="258" dy="13">gain kept</tspan>
      </text>
    </svg>
  );
}

function ProofVisual({ facts }: { facts: IntroFacts }) {
  const b = facts.bridge;
  return (
    <div className="lt-intro-proof">
      {b ? (
        <>
          <p className="lt-intro-stat">
            <span className="lt-num">{usd(b.net)}</span>
            <span>kept after costs</span>
          </p>
          <Waterfall
            label={`Before costs ${usd(b.before)}, minus ${usd(b.fees)} fees and about ${usd(b.impact)} price impact, leaves ${usd(b.net)}`}
            start={{ label: "Before costs", value: b.before }}
            costs={[
              { label: "Fees", value: b.fees },
              { label: "Price impact", value: b.impact },
            ]}
          />
        </>
      ) : (
        <p className="lt-intro-stat">
          <span>Results show here once trades close.</span>
        </p>
      )}
      <p className="lt-intro-seal">
        <SealCheckIcon size={18} weight="fill" aria-hidden />
        <span>
          Saved on <Solana /> every day
        </span>
      </p>
    </div>
  );
}

/**
 * The strategy proposes, you approve: a robot hand reaching for a human one,
 * then one of the Lab's own strategies asking to buy. Approve is pressed and
 * turns green, since nothing trades until you approve. The two smaller
 * promises sit under it as chips.
 */
function BeginVisual({ approve, points, book }: { approve: string; points: string[]; book: string | null }) {
  const icons: Icon[] = [UserCircleIcon, ArrowCounterClockwiseIcon];
  const who = book ?? "A strategy";
  return (
    <div className="lt-intro-begin">
      <Image
        className="lt-intro-art"
        src="/art/hands-meet.png"
        width={1280}
        height={428}
        sizes="(max-width: 760px) 100vw, 420px"
        alt=""
      />
      <div
        className="lt-intro-approve"
        role="img"
        aria-label={`${approve}: ${who} asks to buy, and nothing trades until you approve.`}
      >
        <span className="lt-intro-approve-note">
          <SignatureIcon size={14} aria-hidden />
          {approve}
        </span>
        <span className="lt-intro-approve-ask">
          <span className="lt-intro-approve-mark">
            <StrategyIcon size={18} aria-hidden />
          </span>
          <span>
            <b>{who}</b> wants to <RichText text="buy" />
          </span>
        </span>
        <span className="lt-intro-approve-actions">
          <span className="skip">Skip</span>
          <span className="ok">
            <span className="tick">
              <CheckIcon size={14} weight="bold" aria-hidden />
            </span>
            <span className="labels">
              <span>Approve</span>
              <span className="done">Approved</span>
            </span>
          </span>
        </span>
      </div>
      <ul className="lt-intro-points">
        {points.map((text, i) => {
          const PointIcon = icons[i] ?? UserCircleIcon;
          return (
            <li key={text}>
              <PointIcon size={15} aria-hidden />
              {text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
