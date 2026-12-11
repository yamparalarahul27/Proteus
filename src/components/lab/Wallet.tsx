"use client";

import Link from "next/link";
import { useState } from "react";
import { WalletIcon } from "@phosphor-icons/react/dist/csr/Wallet";
import { CopySimpleIcon } from "@phosphor-icons/react/dist/csr/CopySimple";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { SignOutIcon } from "@phosphor-icons/react/dist/csr/SignOut";
import { SignInIcon } from "@phosphor-icons/react/dist/csr/SignIn";
import { KeyIcon } from "@phosphor-icons/react/dist/csr/Key";
import { HandTapIcon } from "@phosphor-icons/react/dist/csr/HandTap";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PlugsIcon } from "@phosphor-icons/react/dist/csr/Plugs";
import { BellRingingIcon } from "@phosphor-icons/react/dist/csr/BellRinging";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { shortAddress } from "@/lib/lab/wallet";
import { useShell } from "./context";
import { EmptyState, SidePanel, Tag } from "./ui";
import { useWallet } from "./wallet-context";

export function WalletButton({ onOpen }: { onOpen: () => void }) {
  const { account, wallet, session } = useWallet();
  if (!account)
    return (
      <button type="button" className="lt-button primary" onClick={onOpen}>
        <WalletIcon size={18} aria-hidden />
        <span>Connect wallet</span>
      </button>
    );
  return (
    <button
      type="button"
      className="lt-button wallet"
      onClick={onOpen}
      aria-label={`Wallet ${account.address}${session ? ", signed in" : ""}`}
    >
      {wallet?.icon ? (
        // Wallet icons are data URIs supplied by the wallet itself.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={wallet.icon} alt="" width={18} height={18} />
      ) : (
        <WalletIcon size={18} aria-hidden />
      )}
      <span className="lt-num">{shortAddress(account.address)}</span>
      {session && <i className="lt-live-dot" aria-hidden />}
    </button>
  );
}

const SAFETY = [
  { icon: KeyIcon, text: "Your keys stay in your wallet. The Lab never holds funds." },
  { icon: PenNibIcon, text: "Signing in signs a short message. It costs nothing and moves nothing." },
  { icon: HandTapIcon, text: "Every trade waits for you to approve it in your wallet." },
];

export function WalletPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const w = useWallet();
  const [copied, setCopied] = useState(false);
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      icon={WalletIcon}
      title={w.account ? "Your wallet" : "Connect a wallet"}
      sub={w.account ? undefined : "Use any Solana wallet that supports Wallet Standard."}
    >
      {w.error && (
        <div className="lt-callout negative" role="alert">
          <WarningCircleIcon size={18} aria-hidden />
          <span>{w.error}</span>
        </div>
      )}
      {!w.account ? (
        <>
          {w.wallets.length ? (
            <ul className="lt-wallet-list">
              {w.wallets.map((wallet) => (
                <li key={wallet.name}>
                  <button
                    type="button"
                    onClick={() => w.connect(wallet)}
                    disabled={w.busy === "connecting"}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={wallet.icon} alt="" width={28} height={28} />
                    <span>{wallet.name}</span>
                    <span className="lt-wallet-go">
                      {w.busy === "connecting" ? "Check your wallet…" : "Connect"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={PlugsIcon} title="No Solana wallet found">
              Install a wallet extension, then reload this page.{" "}
              <a href="https://phantom.com" target="_blank" rel="noreferrer">
                Phantom
              </a>
              ,{" "}
              <a href="https://solflare.com" target="_blank" rel="noreferrer">
                Solflare
              </a>{" "}
              and{" "}
              <a href="https://backpack.app" target="_blank" rel="noreferrer">
                Backpack
              </a>{" "}
              all work.
            </EmptyState>
          )}
          <ul className="lt-safety">
            {SAFETY.map(({ icon: SafetyIcon, text }) => (
              <li key={text}>
                <SafetyIcon size={18} aria-hidden />
                {text}
              </li>
            ))}
          </ul>
        </>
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
            <button
              type="button"
              className="lt-icon-button"
              aria-label={copied ? "Address copied" : "Copy address"}
              onClick={() => {
                navigator.clipboard?.writeText(w.account!.address).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <CheckIcon size={17} aria-hidden /> : <CopySimpleIcon size={17} aria-hidden />}
            </button>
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
            <div className="lt-step done">
              <CheckIcon size={18} weight="bold" aria-hidden />
              <div>
                <strong>Signed in</strong>
                <span>Follow a strategy to get trade signals.</span>
              </div>
            </div>
          ) : (
            <div className="lt-step">
              <SignInIcon size={18} aria-hidden />
              <div>
                <strong>Sign in to trade</strong>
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
  const [pending, setPending] = useState(false);
  const following = w.following?.includes(bookId) ?? false;
  if (!w.api || !w.session)
    return (
      <button type="button" className="lt-button small" onClick={openWallet}>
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

