"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { shortAddress } from "@/lib/lab/wallet";
import { PAPER_WALLET } from "@/lib/lab/paper";
import { signalAvailability } from "@/lib/lab/watch";
import type { BookId } from "@/lib/lab/mock-data";
import { useLab, useShell, type FollowIntent } from "./context";
import { CopyButton, IconSwap, SidePanel, Solana, Tag } from "./ui";
import { usePaper } from "./Paper";
import { WatchButton } from "./Watch";
import { useWallet } from "./wallet-context";
import { ArrowClockwiseIcon, ArrowUpRightIcon, BellRingingIcon, CheckIcon, HandTapIcon, KeyIcon, PenNibIcon, PlugsIcon, PlusIcon, ShieldCheckIcon, SignatureIcon, SignOutIcon, StrategyIcon, WalletIcon, WarningCircleIcon } from "./icons";

export function WalletButton({ onOpen }: { onOpen: () => void }) {
  const { account, wallet, session, paper } = useWallet();
  if (!account)
    return (
      <button type="button" className="lt-button primary" onClick={onOpen} data-tour="wallet">
        <WalletIcon size={18} />
        <span>Connect wallet</span>
      </button>
    );
  return (
    <button
      type="button"
      className="lt-button wallet"
      onClick={onOpen}
      data-tour="wallet"
      aria-label={`${paper ? "Paper wallet" : "Wallet"} ${account.address}${session ? ", signed in" : ""}`}
    >
      {wallet?.icon ? (
        // Wallet icons are data URIs supplied by the wallet itself.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={wallet.icon} alt="" width={18} height={18} />
      ) : (
        <WalletIcon size={18} />
      )}
      {/* The paper wallet names itself, so it is never taken for a real one. */}
      {paper ? <span>Paper wallet</span> : <span className="lt-num">{shortAddress(account.address)}</span>}
      {session && <i className="lt-live-dot" aria-hidden />}
    </button>
  );
}

/**
 * Where to get a Solana wallet when this browser has none: each wallet's site,
 * its logo (from its own site, saved with the app) and its colour for the
 * initial shown if the logo can't load.
 */
const GET_WALLETS = [
  { name: "Phantom", href: "https://phantom.com", logo: "/brand/wallets/phantom.svg", color: "#ab9ff2" },
  { name: "Solflare", href: "https://solflare.com", logo: "/brand/wallets/solflare.svg", color: "#ffef46" },
  { name: "Backpack", href: "https://backpack.app", logo: "/brand/wallets/backpack.svg", color: "#e33e3f" },
];

/** A wallet's logo; a tile in its colour with its initial if the logo can't load. */
function WalletLogo({ get }: { get: (typeof GET_WALLETS)[number] }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="lt-wallet-initial" style={{ background: get.color }} aria-hidden>
        {get.name[0]}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={get.logo} alt="" width={28} height={28} onError={() => setFailed(true)} />;
}

const SAFETY = [
  { icon: KeyIcon, text: "Your keys stay in your wallet. The Lab never holds funds." },
  { icon: PenNibIcon, text: "Signing in signs a short message. It costs nothing and moves nothing." },
  { icon: HandTapIcon, text: "Every trade waits for you to approve it in your wallet." },
];

/**
 * The strategy the visitor chose Follow on, kept in view through connect and
 * sign-in, with what following it can deliver, ending in one explicit Follow.
 */
function FollowIntentCard({ intent, onClose }: { intent: FollowIntent; onClose: () => void }) {
  const w = useWallet();
  const { bookFor } = useLab();
  const [pending, setPending] = useState(false);
  const book = bookFor(intent.bookId as BookId);
  // The paper backend runs every sample strategy as one that sends signals.
  const availability = signalAvailability(
    w.paper ? { sample: false, liveMode: "alert", enabled: true } : { sample: !w.api, liveMode: book?.liveMode, enabled: book?.enabled },
  );
  const following = w.following?.includes(intent.bookId) ?? false;
  const steps = [
    { label: "Connect", done: !!w.account },
    { label: "Sign in", done: !!w.session },
    { label: "Follow", done: following },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <section className={`lt-follow-intent ${availability.tone}`} aria-label={`Follow ${intent.bookName}`}>
      <header>
        <span className="lt-follow-intent-icon">
          <StrategyIcon size={20} weight="duotone" aria-hidden />
        </span>
        <div>
          <small>You chose</small>
          <strong>{intent.bookName}</strong>
        </div>
        <Tag tone={availability.tone}>{availability.label}</Tag>
      </header>
      {w.api && (
        <ol className="lt-follow-steps" aria-label="Steps to follow">
          {steps.map((s, i) => (
            <li
              key={s.label}
              className={s.done ? "done" : i === current ? "current" : ""}
              aria-current={i === current ? "step" : undefined}
            >
              <i aria-hidden>
                <IconSwap show={s.done ? "done" : "step"} icons={{ step: i + 1, done: <CheckIcon size={12} weight="bold" /> }} />
              </i>
              {s.label}
            </li>
          ))}
        </ol>
      )}
      <p>{availability.detail}</p>
      {w.api && w.session && !following && (
        <button
          type="button"
          className="lt-button primary"
          disabled={pending || w.following === null}
          onClick={async () => {
            setPending(true);
            await w.setFollowing(intent.bookId, true);
            setPending(false);
          }}
        >
          <PlusIcon size={15} weight="bold" aria-hidden />
          {pending ? "Following…" : `Follow ${intent.bookName}`}
        </button>
      )}
      {following && (
        <p className="lt-follow-done">
          <CheckIcon size={16} weight="bold" aria-hidden />
          <span>
            You follow {intent.bookName}.{" "}
            {availability.signals
              ? "Its signals show on the Trade desk while you’re signed in. Each one expires, so check back."
              : "Signals start once it sends them. Until then, watch it on this device."}
          </span>
        </p>
      )}
      {following && availability.signals ? (
        <Link href="/trade" className="lt-button" onClick={onClose}>
          <BellRingingIcon size={17} aria-hidden /> Open trade desk
        </Link>
      ) : (
        book &&
        !availability.signals && (
          <div className="lt-follow-watch">
            <span>No wallet needed to keep an eye on it:</span>
            <WatchButton book={book} />
          </div>
        )
      )}
    </section>
  );
}

export function WalletPanel({
  open,
  onClose,
  intent = null,
}: {
  open: boolean;
  onClose: () => void;
  intent?: FollowIntent | null;
}) {
  const w = useWallet();
  const setup = !!usePaper()?.setup;
  // During the paper setup its card leads: once the paper wallet connects,
  // the picker closes, as a real wallet's does, and the card's next step is
  // the one on screen rather than a second copy of it in here. It leaves in
  // the same render the wallet connects in, so it slides out as the picker
  // it was, never showing the connected view on its way.
  const [connected, setConnected] = useState(!!w.account);
  const [leaving, setLeaving] = useState(false);
  if (!!w.account !== connected) {
    setConnected(!!w.account);
    if (open && w.account && w.paper && setup && !intent) setLeaving(true);
  }
  if (leaving && !open) setLeaving(false);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (leaving) close();
  }, [leaving]);
  const safeId = useId();
  const [reloading, setReloading] = useState(false);
  const paperWallet = w.wallets.find((x) => x.name === PAPER_WALLET);
  const own = w.wallets.filter((x) => x.name !== PAPER_WALLET);
  const walletRow = (wallet: (typeof w.wallets)[number]) => (
    <li key={wallet.name}>
      <button
        type="button"
        className={wallet.name === PAPER_WALLET ? "paper" : undefined}
        onClick={() => w.connect(wallet)}
        disabled={w.busy === "connecting"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={wallet.icon} alt="" width={28} height={28} />
        {wallet.name === PAPER_WALLET ? (
          <span className="lt-wallet-name">
            {wallet.name}
            <small>Paper money: try every step, nothing is sent</small>
          </span>
        ) : (
          <span>{wallet.name}</span>
        )}
        <span className="lt-wallet-go">
          {/* The paper wallet asks in this panel itself: its row has no other window to point to. */}
          {w.busy === "connecting" && wallet.name !== PAPER_WALLET ? "Check your wallet…" : "Connect"}
        </span>
      </button>
    </li>
  );
  return (
    <SidePanel
      open={open && !leaving}
      onClose={onClose}
      icon={WalletIcon}
      title={intent ? `Follow ${intent.bookName}` : w.account ? "Your wallet" : "Connect a wallet"}
      sub={
        w.account ? undefined : (
          <>
            Use any <Solana /> wallet that supports Wallet Standard.
          </>
        )
      }
    >
      {intent && <FollowIntentCard intent={intent} onClose={onClose} />}
      {w.error && (
        <div className="lt-callout negative" role="alert">
          <WarningCircleIcon size={18} aria-hidden />
          <span>{w.error}</span>
        </div>
      )}
      {!w.account ? (
        <div className="lt-wallet-connect">
          {paperWallet && (
            <section className="lt-wallet-group">
              <h3 className="lt-wallet-section">Try it first</h3>
              <ul className="lt-wallet-list">{walletRow(paperWallet)}</ul>
            </section>
          )}
          <section className="lt-wallet-group">
            <h3 className="lt-wallet-section">Your wallet</h3>
            {own.length > 0 ? (
              <ul className="lt-wallet-list">{own.map(walletRow)}</ul>
            ) : (
              <div className="lt-wallet-none">
                <p className="lt-wallet-none-note">
                  <PlugsIcon size={16} aria-hidden />
                  <span>
                    No <Solana /> wallet in this browser. Install one to connect it here.
                  </span>
                </p>
                <ul className="lt-wallet-list">
                  {GET_WALLETS.map((get) => (
                    <li key={get.name}>
                      <a className="lt-wallet-install" href={get.href} target="_blank" rel="noreferrer">
                        <WalletLogo get={get} />
                        <span>{get.name}</span>
                        <span className="lt-wallet-go">
                          Install <ArrowUpRightIcon size={13} aria-hidden />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                <div className="lt-wallet-reload">
                  <span>Installed one?</span>
                  <button
                    type="button"
                    className="lt-button small"
                    disabled={reloading}
                    onClick={() => {
                      setReloading(true);
                      window.location.reload();
                    }}
                  >
                    <ArrowClockwiseIcon size={15} aria-hidden className={reloading ? "lt-spin" : undefined} />
                    {reloading ? "Reloading…" : "Reload page"}
                  </button>
                </div>
              </div>
            )}
          </section>
          <section className="lt-wallet-safe" aria-labelledby={safeId}>
            <h3 id={safeId}>
              <ShieldCheckIcon size={18} aria-hidden /> Safe by design
            </h3>
            <ul>
              {SAFETY.map(({ icon: SafetyIcon, text }) => (
                <li key={text}>
                  <span className="lt-wallet-safe-icon">
                    <SafetyIcon size={16} aria-hidden />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <>
          <div className="lt-wallet-card">
            {w.wallet?.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={w.wallet.icon} alt="" width={32} height={32} />
            )}
            <div>
              <small>{w.wallet?.name}</small>
              <strong className="lt-num">{shortAddress(w.account.address)}</strong>
            </div>
            <CopyButton value={w.account.address} label="wallet address" />
          </div>
          {!w.api ? (
            <div className="lt-callout warning">
              <PlugsIcon size={18} aria-hidden />
              <span>
                This preview runs on sample data, so there is nothing to trade yet.
                Trading turns on when the app is connected to the Lab backend.
              </span>
            </div>
          ) : w.session ? (
            !intent && (
              <div className="lt-step done">
                <CheckIcon size={18} weight="bold" aria-hidden />
                <div>
                  <strong>Signed in</strong>
                  <span>Follow a strategy to get trade signals.</span>
                </div>
              </div>
            )
          ) : (
            <div className="lt-step">
              <SignatureIcon size={18} aria-hidden />
              <div>
                <strong>{intent ? `Sign in to follow ${intent.bookName}` : "Sign in to trade"}</strong>
                <span>Your wallet signs a message to prove it is yours. No transaction, no fee.</span>
                <button
                  type="button"
                  className="lt-button primary"
                  onClick={() => w.signIn()}
                  disabled={w.busy === "signing-in"}
                >
                  {w.busy === "signing-in" ? "Approve in your wallet…" : "Sign in with wallet"}
                </button>
              </div>
            </div>
          )}
          <div className="lt-sheet-links">
            <Link href="/trade" className="lt-button" onClick={onClose}>
              <BellRingingIcon size={17} aria-hidden />
              Open trade desk
            </Link>
            <button type="button" className="lt-button ghost" onClick={() => w.disconnect()}>
              <SignOutIcon size={17} aria-hidden />
              Disconnect
            </button>
          </div>
        </>
      )}
    </SidePanel>
  );
}

/** Follow a strategy with the connected wallet, or start connecting. */
export function FollowButton({ bookId, compact = false }: { bookId: string; compact?: boolean }) {
  const w = useWallet();
  const { openWallet } = useShell();
  const { bookFor } = useLab();
  const [pending, setPending] = useState(false);
  const following = w.following?.includes(bookId) ?? false;
  const bookName = bookFor(bookId as BookId)?.name ?? bookId;
  if (!w.api || !w.session)
    return (
      <button type="button" className="lt-button small" onClick={() => openWallet({ bookId, bookName })}>
        <PlusIcon size={15} weight="bold" aria-hidden />
        {compact ? "Follow" : "Follow with wallet"}
      </button>
    );
  return (
    <button
      type="button"
      className={`lt-button small ${following ? "on" : ""}`}
      aria-pressed={following}
      disabled={pending || w.following === null}
      onClick={async () => {
        setPending(true);
        await w.setFollowing(bookId, !following);
        setPending(false);
      }}
    >
      {following ? (
        <>
          <CheckIcon size={15} weight="bold" aria-hidden /> Following
        </>
      ) : (
        <>
          <PlusIcon size={15} weight="bold" aria-hidden /> Follow
        </>
      )}
    </button>
  );
}

export function WalletTag() {
  const { account } = useWallet();
  if (!account) return null;
  return <Tag icon={WalletIcon}>{shortAddress(account.address)}</Tag>;
}

