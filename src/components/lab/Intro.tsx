"use client";

import Image from "next/image";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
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
import { CHECK_ICONS } from "./Screener";
import { CornerMosaic, FallbackMark, RichText, Solana, type Icon } from "./ui";
import { ArrowCounterClockwiseIcon, CaretLeftIcon, CaretRightIcon, CheckIcon, CoinsIcon, SealCheckIcon, ShieldCheckIcon, SignatureIcon, StrategyIcon, TrafficSignalIcon, UserCircleIcon, WalletIcon } from "./icons";

export type IntroChoice = "explore" | "wallet";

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
                {current.where.map(({ label }) => {
                  const WhereIcon = WHERE_ICONS[label];
                  return (
                    <span key={label} className="lt-intro-chip">
                      {WhereIcon && <WhereIcon size={14} aria-hidden />}
                      {label}
                    </span>
                  );
                })}
              </p>
            )}
          </div>
          <div className="lt-intro-visual">
            <StepVisual
              id={current.id}
              facts={facts}
              live={lab.status !== "sample"}
              points={begin.points}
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
            <span className="lt-intro-count lt-num" aria-hidden>
              {step + 1} / {INTRO_STEPS.length}
            </span>
          </div>
          <div className="lt-intro-actions">
            {step > 0 && (
              <button type="button" className="lt-button ghost" onClick={() => go(step - 1)}>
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
              <button type="button" className="lt-button primary large" onClick={() => onDone("explore")}>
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
  points,
  onPick,
}: {
  id: string;
  facts: IntroFacts;
  live: boolean;
  points: string[];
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
      return <BeginVisual points={points} />;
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

/** A small picture of each part: the checks, the exit, the kept result. */
function DeckArt({ tone, facts }: { tone: (typeof DECK)[number]["tone"]; facts: IntroFacts }) {
  if (tone === "buy")
    return (
      <span className="lt-deck-checks">
        {SCREEN_CHECKS.map(({ key }) => (
          <span key={key}>
            <CheckIcon size={13} weight="bold" aria-hidden />
          </span>
        ))}
      </span>
    );
  if (tone === "sell")
    return (
      <svg className="lt-deck-line" viewBox="0 0 160 48" aria-hidden>
        <line className="stop" x1="4" y1="42" x2="156" y2="42" />
        <polyline className="after" points="124,20 140,32 156,40" />
        <polyline className="price" points="4,36 22,32 36,38 54,26 72,22 90,12 106,4 124,20" />
        <polyline className="trail" points="70,34 90,22 106,20 124,20" />
        <circle cx="124" cy="20" r="4.5" />
      </svg>
    );
  return facts.bridge ? (
    <span className="lt-deck-kept">
      <span className="lt-num">{usd(facts.bridge.net)}</span>
      kept after costs
    </span>
  ) : (
    <span className="lt-deck-kept">
      <span>
        Saved on <Solana /> daily
      </span>
    </span>
  );
}

function BuyVisual({ facts, live }: { facts: IntroFacts; live: boolean }) {
  return (
    <div className="lt-intro-buy">
      {facts.screened > 0 && (
        <p className="lt-intro-stat">
          <span className="lt-num">
            {facts.passed} of {facts.screened}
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
      {live && <p className="lt-intro-source">Data by CoinGecko API</p>}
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

/** The strategy proposes, you approve: a robot hand reaching for a human one, above the three points. */
function BeginVisual({ points }: { points: string[] }) {
  const icons: Icon[] = [UserCircleIcon, SignatureIcon, ArrowCounterClockwiseIcon];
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
      <ul className="lt-intro-points">
        {points.map((text, i) => {
          const PointIcon = icons[i] ?? UserCircleIcon;
          return (
            <li key={text}>
              <span>
                <PointIcon size={20} aria-hidden />
              </span>
              {text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
