"use client";

import Link from "next/link";
import { CompassIcon } from "@phosphor-icons/react/dist/csr/Compass";
import { TrafficSignalIcon } from "@phosphor-icons/react/dist/csr/TrafficSignal";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { StrategyIcon } from "@phosphor-icons/react/dist/csr/Strategy";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { SealCheckIcon } from "@phosphor-icons/react/dist/csr/SealCheck";
import { WalletIcon } from "@phosphor-icons/react/dist/csr/Wallet";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { SidePanel, type Icon } from "./ui";

export const GUIDE: { icon: Icon; title: string; text: string; href: string; cta: string }[] = [
  {
    icon: TrafficSignalIcon,
    title: "Read the market",
    text: "Strategies only buy when the market is risk on: SOL trades above its 3-day average and most eligible tokens are up on the day. Trending Control ignores this on purpose, so you can see whether the filter earns its keep.",
    href: "/",
    cta: "See the market",
  },
  {
    icon: ShieldCheckIcon,
    title: "Screen for safety",
    text: "Trending pools come from CoinGecko. Each token must pass six checks: liquidity, volume, pool age, mint and freeze authority revoked, and prices that agree. Most tokens fail at least one.",
    href: "/screener",
    cta: "Open the screener",
  },
  {
    icon: StrategyIcon,
    title: "Compare strategies",
    text: "Three rule sets trade the same tokens with the same capital. Results subtract fees and price impact, so you see what is left after real costs.",
    href: "/books",
    cta: "Compare strategies",
  },
  {
    icon: CoinsIcon,
    title: "Know every exit",
    text: "Each position has a stop, a trailing stop and a time limit, fixed before it opens. The ladder on each row shows where the price sits between them.",
    href: "/positions",
    cta: "See positions",
  },
  {
    icon: SealCheckIcon,
    title: "Check the record",
    text: "Each UTC day, every journal row is hashed and the hash is posted to Solana as a memo. Recompute any day here and compare it with the chain.",
    href: "/proofs",
    cta: "Verify a day",
  },
  {
    icon: WalletIcon,
    title: "Trade with your wallet",
    text: "Follow a strategy and it sends you signals. Review the Jupiter quote, then approve the swap in your own wallet. Nothing moves without your signature.",
    href: "/trade",
    cta: "Open the trade desk",
  },
];

export function GuidePanel({
  open,
  step,
  setStep,
  onClose,
  onReplayIntro,
}: {
  open: boolean;
  step: number;
  setStep: (step: number) => void;
  onClose: () => void;
  onReplayIntro?: () => void;
}) {
  const current = GUIDE[step] ?? GUIDE[0];
  const StepIcon = current.icon;
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      icon={CompassIcon}
      title="How Long-Tail Lab works"
      sub={`Step ${step + 1} of ${GUIDE.length}`}
      footer={
        <div className="lt-guide-nav">
          <button
            type="button"
            className="lt-button ghost"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            <ArrowLeftIcon size={16} aria-hidden /> Back
          </button>
          {step < GUIDE.length - 1 ? (
            <button type="button" className="lt-button primary" onClick={() => setStep(step + 1)}>
              Next <ArrowRightIcon size={16} aria-hidden />
            </button>
          ) : (
            <button type="button" className="lt-button primary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      }
    >
      <div className="lt-guide-step" key={step}>
        <span className="lt-guide-icon">
          <StepIcon size={30} weight="duotone" aria-hidden />
        </span>
        <h3>{current.title}</h3>
        <p>{current.text}</p>
        <Link className="lt-text-link" href={current.href} onClick={onClose}>
          {current.cta} <ArrowRightIcon size={15} aria-hidden />
        </Link>
      </div>
      <ol className="lt-guide-list" aria-label="Guide steps">
        {GUIDE.map((g, i) => {
          const GIcon = g.icon;
          return (
            <li key={g.title}>
              <button
                type="button"
                aria-current={i === step ? "step" : undefined}
                className={i < step ? "seen" : ""}
                onClick={() => setStep(i)}
              >
                <GIcon size={18} aria-hidden />
                {g.title}
              </button>
            </li>
          );
        })}
      </ol>
      {onReplayIntro && (
        <button type="button" className="lt-text-link lt-guide-replay" onClick={onReplayIntro}>
          <ArrowCounterClockwiseIcon size={15} aria-hidden /> Replay the welcome tour
        </button>
      )}
    </SidePanel>
  );
}
