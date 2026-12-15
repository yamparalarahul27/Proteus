"use client";

import Link from "next/link";
import { LIVE_WALLET, solscanAccount } from "@/lib/lab/wallets";
import { shortAddress } from "@/lib/lab/wallet";
import { Page, type Icon } from "./ui";
import { GithubLink } from "./Wallets";
import { ArrowRightIcon, ArrowUpRightIcon, CodeIcon, ClockIcon, RocketIcon, SealCheckIcon, SignatureIcon } from "./icons";

type Stage = {
  stage: "Now" | "Next" | "Later";
  icon: Icon;
  title: string;
  points: string[];
  tone: "now" | "next" | "later";
};

/** Where Proteus is going: what works today, what visitors' wallets bring next, and later. */
const STAGES: Stage[] = [
  {
    stage: "Now",
    tone: "now",
    icon: SealCheckIcon,
    title: "Watch the bot, check every trade",
    points: [
      "All three strategies trade on paper, priced from live Jupiter quotes.",
      "One strategy also trades real money from the bot’s live wallet. Every swap links to Solscan.",
      "Each day’s trades are sealed on Solana as a proof.",
      "The code is open: clone it, read the rules, run your own bot.",
    ],
  },
  {
    stage: "Next",
    tone: "next",
    icon: SignatureIcon,
    title: "Sign in with your wallet",
    points: [
      "Connect your own Solana wallet.",
      "Follow a strategy and get its buy and sell signals here.",
      "Check each token the strategy picked, then review and sign every trade yourself.",
    ],
  },
  {
    stage: "Later",
    tone: "later",
    icon: RocketIcon,
    title: "Hands-off, for anyone",
    points: [
      "Let a strategy trade hands-off for you, within limits you set: risk per trade, daily loss, a kill switch.",
      "Your wallet, your keys: nothing leaves without the rules you agreed to.",
    ],
  },
];

/** The Trade page until visitors can connect a wallet: the plan, and what to do today. */
export function TradeSoon() {
  return (
    <Page
      title="Trade, coming soon"
      sub="Soon you’ll follow a strategy with your own wallet. Here’s where Proteus is going, and what you can do today."
    >
      <ol className="lt-roadmap">
        {STAGES.map(({ stage, tone, icon: StageIcon, title, points }) => (
          <li key={stage} className={`lt-roadmap-stage ${tone}`}>
            <header>
              <span className="lt-roadmap-icon" aria-hidden>
                <StageIcon size={20} />
              </span>
              <span className="lt-roadmap-when">
                {tone === "now" ? <i className="lt-live-dot" aria-hidden /> : <ClockIcon size={13} aria-hidden />}
                {stage}
              </span>
            </header>
            <h2>{title}</h2>
            <ul>
              {points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {tone === "now" && (
              <div className="lt-roadmap-links">
                <a className="lt-text-link" href={solscanAccount(LIVE_WALLET)} target="_blank" rel="noreferrer">
                  Live wallet <span className="lt-num">{shortAddress(LIVE_WALLET)}</span> <ArrowUpRightIcon size={13} aria-hidden />
                </a>
                <Link className="lt-text-link" href="/proofs">
                  Proofs <ArrowRightIcon size={14} aria-hidden />
                </Link>
              </div>
            )}
          </li>
        ))}
      </ol>

      <section className="lt-panel lt-run-cta">
        <span className="lt-roadmap-icon" aria-hidden>
          <CodeIcon size={20} />
        </span>
        <div>
          <h2>Don’t want to wait? Run your own bot.</h2>
          <p>Proteus is open source. Clone it, set your own keys and strategy limits, and trade on paper first.</p>
        </div>
        <div className="lt-run-cta-actions">
          <Link className="lt-button primary" href="/run">
            Run your own <ArrowRightIcon size={15} aria-hidden />
          </Link>
          <GithubLink />
        </div>
      </section>
    </Page>
  );
}
