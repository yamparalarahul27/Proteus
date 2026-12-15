"use client";

import Link from "next/link";
import { shortAddress } from "@/lib/lab/wallet";
import { GITHUB_URL, LIVE_WALLET, solscanAccount, type WalletView } from "@/lib/lab/wallets";
import { ArrowUpRightIcon, FlaskIcon, GithubMark, ClockIcon } from "./icons";

const VIEW_LABEL: Record<WalletView, string> = { paper: "Paper", live: "Live" };

/**
 * The bot's two wallets, one at a time across the whole app: Paper, every
 * strategy with simulated fills, or Live, real swaps from its own wallet.
 * With Live in view, its address links to Solscan.
 */
export function WalletSwitch({ view, onChange }: { view: WalletView; onChange: (view: WalletView) => void }) {
  return (
    <div className="lt-wallet-switch" data-tour="wallet">
      <div className="lt-wallet-seg" role="group" aria-label="Wallet in view">
        {(["paper", "live"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)}>
            {v === "paper" ? <FlaskIcon size={15} aria-hidden /> : <i className="lt-live-dot" aria-hidden />}
            <span>{VIEW_LABEL[v]}</span>
          </button>
        ))}
      </div>
      {view === "live" && (
        <a
          className="lt-wallet-address"
          href={solscanAccount(LIVE_WALLET)}
          target="_blank"
          rel="noreferrer"
          aria-label={`The bot’s live wallet, ${LIVE_WALLET}, on Solscan`}
        >
          <span className="lt-num">{shortAddress(LIVE_WALLET)}</span>
          <ArrowUpRightIcon size={13} aria-hidden />
        </a>
      )}
    </div>
  );
}

/** The open-source repository, to read the code or clone it and run your own bot. */
export function GithubLink({ label = "GitHub", className = "" }: { label?: string; className?: string }) {
  return (
    <a
      className={`lt-button ghost lt-github-button ${className}`}
      href={GITHUB_URL}
      target="_blank"
      rel="noreferrer"
      aria-label="Proteus on GitHub"
      title="Open source on GitHub"
    >
      <GithubMark size={17} />
      <span>{label}</span>
    </a>
  );
}

/** Which wallet traded a position: Live in green with a dot, Paper quiet. */
export function ModeTag({ mode }: { mode?: "paper" | "live" }) {
  return mode === "live" ? (
    <span className="lt-mode-tag live">
      <i className="lt-live-dot" aria-hidden />
      Live
    </span>
  ) : (
    <span className="lt-mode-tag">Paper</span>
  );
}

/**
 * Following a strategy with your own wallet is coming: for now the button
 * says so and leads to the Trade page, which shows what's next.
 */
export function FollowSoon({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      className={`lt-button ${compact ? "small" : ""} lt-follow-soon`}
      href="/trade"
      title="Follow with your own wallet: coming soon"
    >
      <ClockIcon size={15} aria-hidden />
      Follow
      <span className="lt-soon-chip">Soon</span>
    </Link>
  );
}
