"use client";

import { useCallback, useEffect, useState } from "react";
import { SwapIcon } from "@phosphor-icons/react/dist/csr/Swap";
import { WalletIcon } from "@phosphor-icons/react/dist/csr/Wallet";
import { BellRingingIcon } from "@phosphor-icons/react/dist/csr/BellRinging";
import { StrategyIcon } from "@phosphor-icons/react/dist/csr/Strategy";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { SignInIcon } from "@phosphor-icons/react/dist/csr/SignIn";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { ClockCountdownIcon } from "@phosphor-icons/react/dist/csr/ClockCountdown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { PlugsIcon } from "@phosphor-icons/react/dist/csr/Plugs";
import { ArrowDownLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowDownLeft";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { KeyIcon } from "@phosphor-icons/react/dist/csr/Key";
import { HandTapIcon } from "@phosphor-icons/react/dist/csr/HandTap";
import { price, timestamp, usd } from "@/lib/lab/mock-data";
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
import { useLab, useShell } from "./context";
import {
  Change,
  EmptyState,
  InfoTip,
  Num,
  Page,
  Panel,
  SidePanel,
  Tag,
  TokenName,
  duration,
  useNow,
  type Tone,
} from "./ui";
import { useWallet } from "./wallet-context";

const POLL_MS = 15_000;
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
const LIVE_MODE: Record<BookSummary["live_mode"], { label: string; tone: Tone }> = {
  alert: { label: "Sends signals", tone: "positive" },
  auto: { label: "Trades its own wallet", tone: "neutral" },
  off: { label: "Paper only", tone: "neutral" },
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
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
    // expireSession changes identity each render; the session token is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, session?.token, tick]);
  return { desk, refresh };
}

export function Trade() {
  const w = useWallet();
  const { openWallet } = useShell();
  const { live } = useLab();

  if (!w.account)
    return (
      <Page title="Trade" sub="Turn a strategy’s signals into real swaps, signed by your own wallet.">
        <Panel className="lt-trade-intro">
          <HowItWorks />
          <div className="lt-trade-cta">
            <button type="button" className="lt-button primary large" onClick={openWallet}>
              <WalletIcon size={20} aria-hidden /> Connect wallet
            </button>
            <ul className="lt-safety inline">
              <li><KeyIcon size={16} aria-hidden /> Keys stay in your wallet</li>
              <li><HandTapIcon size={16} aria-hidden /> You approve every trade</li>
            </ul>
          </div>
        </Panel>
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
      </Page>
    );

  if (!w.session)
    return (
      <Page title="Trade" sub="Turn a strategy’s signals into real swaps, signed by your own wallet.">
        <EmptyState
          icon={SignInIcon}
          title="Sign in with your wallet"
          action={
            <button type="button" className="lt-button primary" onClick={() => w.signIn()} disabled={w.busy === "signing-in"}>
              <PenNibIcon size={17} aria-hidden />
              {w.busy === "signing-in" ? "Approve in your wallet…" : "Sign message"}
            </button>
          }
        >
          Your wallet signs a short message to prove the address is yours. It is not a
          transaction and costs nothing.
        </EmptyState>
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
  const { names } = useLab();
  const now = useNow();
  const [review, setReview] = useState<Signal | null>(null);
  const waiting = (desk.signals ?? []).filter((s) => ACTIVE.has(s.status) && (!now || Date.parse(s.expires_at) > now));
  const recent = (desk.signals ?? []).filter((s) => !waiting.includes(s)).slice(0, 12);
  const followed = new Set(w.following ?? []);
  const bookName = (id: string) => desk.books?.find((b) => b.id === id)?.name ?? id;
  const openPositions = (desk.positions ?? []).filter((p) => p.status !== "closed");
  const closedPositions = (desk.positions ?? []).filter((p) => p.status === "closed");

  async function skip(signal: Signal) {
    if (!w.api || !w.session) return;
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
          <ArrowClockwiseIcon size={16} aria-hidden /> Refresh
        </button>
      }
    >
      {desk.error && (
        <p className="lt-callout negative" role="alert">
          <WarningCircleIcon size={18} aria-hidden />
          <span>{desk.error}</span>
        </p>
      )}
      <div className="lt-grid desk">
        <Panel title="Signals waiting" icon={BellRingingIcon} className="span-2 flush-body">
          {desk.signals === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading signals…" />
          ) : waiting.length ? (
            <ul className="lt-rows">
              {waiting.map((s) => (
                <li key={s.id} className="lt-row lt-signal-row">
                  <Tag tone={s.side === "buy" ? "positive" : "warning"} icon={s.side === "buy" ? ArrowDownLeftIcon : ArrowUpRightIcon}>
                    {s.side === "buy" ? "Buy" : "Sell"}
                  </Tag>
                  <TokenName symbol={s.token.symbol} image={tokenImage(s.token.image_url)} sub={bookName(s.book_id)} />
                  <span className="lt-num-cell">
                    <Num>{s.notional_usd ? usd(Number(s.notional_usd)) : "Whole position"}</Num>
                    <small>{s.reason}</small>
                  </span>
                  <span className="lt-countdown">
                    <ClockCountdownIcon size={15} aria-hidden />
                    <Num>{now ? duration(Date.parse(s.expires_at) - now) : "—"}</Num>
                  </span>
                  <span className="lt-row-actions">
                    <button type="button" className="lt-button small ghost" onClick={() => skip(s)}>
                      Skip
                    </button>
                    <button type="button" className="lt-button small primary" onClick={() => setReview(s)}>
                      Review
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={BellRingingIcon} title="No signals right now">
              {followed.size
                ? "Your strategies haven’t found a trade. Signals appear here, and they expire, so keep this tab open or check back."
                : "Follow a strategy below. When it wants to trade, the signal shows up here."}
            </EmptyState>
          )}
        </Panel>

        <Panel title="Strategies you follow" icon={StrategyIcon} hint="A strategy only sends signals when the backend runs it in alert mode.">
          {desk.books === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading…" />
          ) : (
            <ul className="lt-follow-list">
              {desk.books.map((b) => {
                const on = followed.has(b.id);
                const mode = LIVE_MODE[b.live_mode];
                return (
                  <li key={b.id}>
                    <span>
                      <strong>{b.name}</strong>
                      <Tag tone={mode.tone}>{mode.label}</Tag>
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

        <Panel title="Your positions" icon={CoinsIcon} className="span-2 flush-body">
          {desk.positions === null ? (
            <EmptyState icon={CircleNotchIcon} title="Loading…" />
          ) : openPositions.length || closedPositions.length ? (
            <ul className="lt-rows">
              {[...openPositions, ...closedPositions.slice(0, 8)].map((p) => {
                const pnl = Number(p.status === "closed" ? p.pnl_usd : p.unrealized_pnl_usd);
                return (
                  <li key={p.id} className="lt-row lt-mine-row">
                    <TokenName symbol={p.token.symbol} image={tokenImage(p.token.image_url)} sub={names[p.token.symbol] ?? p.token.name} />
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
                        <Tag tone="positive">Stop {price(Number(p.stop_price))}</Tag>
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

        <Panel title="Recent signals" icon={ClockCounterClockwiseIcon}>
          {recent.length ? (
            <ul className="lt-recent">
              {recent.map((s) => {
                const st = SIGNAL_STATUS[ACTIVE.has(s.status) ? "expired" : s.status];
                return (
                  <li key={s.id}>
                    <span>
                      <strong>
                        {s.side === "buy" ? "Buy" : "Sell"} {s.token.symbol}
                      </strong>
                      <small className="lt-num">{timestamp(s.created_at)}</small>
                    </span>
                    <Tag tone={st.tone}>{st.label}</Tag>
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
        open={!!review}
        onClose={() => {
          setReview(null);
          refresh();
        }}
        icon={SwapIcon}
        title={review ? `${review.side === "buy" ? "Buy" : "Sell"} ${review.token.symbol}` : "Review"}
        sub={review ? bookName(review.book_id) : undefined}
        wide
      >
        {review && <Review signal={review} onDone={refresh} />}
      </SidePanel>
    </Page>
  );
}

type Stage =
  | { name: "idle" }
  | { name: "quoting" }
  | { name: "ready"; prepared: PreparedSignal }
  | { name: "signing"; prepared: PreparedSignal }
  | { name: "sending"; prepared: PreparedSignal }
  | { name: "done"; result: SubmitResult }
  | { name: "error"; message: string; prepared?: PreparedSignal };

function Review({ signal, onDone }: { signal: Signal; onDone: () => void }) {
  const w = useWallet();
  const { regime } = useLab();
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

  const prepared = "prepared" in stage ? stage.prepared : undefined;
  const expiresAt = Date.parse(prepared?.expires_at ?? signal.expires_at);
  const expired = now > 0 && expiresAt <= now;
  const impact = prepared ? Number(prepared.quote.price_impact_pct) : null;
  const adverse = impact === null ? null : Math.max(0, -impact);

  return (
    <div className="lt-review">
      <div className="lt-detail-hero">
        <TokenName symbol={signal.token.symbol} image={tokenImage(signal.token.image_url)} sub={signal.reason} size={40} />
        <Tag tone={signal.side === "buy" ? "positive" : "warning"}>{signal.side === "buy" ? "Buy" : "Sell"}</Tag>
      </div>

      {stage.name === "done" ? (
        "position" in stage.result && stage.result.position ? (
          <EmptyState icon={CheckIcon} tone="positive" title="Filled">
            {signal.side === "buy"
              ? `You hold ${Number(stage.result.position.qty).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${signal.token.symbol}. The stop is ${price(Number(stage.result.position.stop_price))}.`
              : "The position is closed."}
          </EmptyState>
        ) : (
          <EmptyState icon={CircleNotchIcon} tone="warning" title="Sent, waiting for Solana">
            Your swap was submitted. It shows as filled once the network confirms it. You can close this panel.
          </EmptyState>
        )
      ) : (
        <>
          <dl className="lt-quote">
            <div>
              <dt>{signal.side === "buy" ? "You spend" : "Position value"}</dt>
              <dd className="lt-num">
                {prepared ? usd(Number(prepared.quote.in_usd)) : signal.notional_usd ? `≈ ${usd(Number(signal.notional_usd))}` : "—"}
              </dd>
            </div>
            <div>
              <dt>{signal.side === "buy" ? `You receive (${signal.token.symbol})` : "You receive"}</dt>
              <dd className="lt-num">{prepared ? Number(prepared.quote.out_amount).toLocaleString("en-US", { maximumFractionDigits: 6 }) : "—"}</dd>
            </div>
            <div>
              <dt>
                Price impact
                <InfoTip>How much this swap moves the price against you. Trades above the cap are blocked.</InfoTip>
              </dt>
              <dd className={`lt-num ${adverse !== null && regime.impactCapPct !== null && adverse > regime.impactCapPct ? "lt-neg" : ""}`}>
                {adverse === null ? "—" : `${adverse.toFixed(2)}%`}
                {regime.impactCapPct !== null && <small> cap {regime.impactCapPct.toFixed(2)}%</small>}
              </dd>
            </div>
            <div>
              <dt>{prepared ? "Quote expires in" : "Signal expires in"}</dt>
              <dd className="lt-num">{now ? (expired ? "Expired" : duration(expiresAt - now)) : "—"}</dd>
            </div>
          </dl>

          <p className="lt-callout warning">
            <WarningIcon size={18} aria-hidden />
            <span>
              This is a real swap on Solana mainnet, routed by Jupiter, from your own wallet. Check the
              amounts your wallet shows before you approve.
            </span>
          </p>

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
                disabled={stage.name === "quoting" || expired}
              >
                {stage.name === "quoting" ? <CircleNotchIcon size={18} className="lt-spin" aria-hidden /> : <SwapIcon size={18} aria-hidden />}
                {stage.name === "quoting" ? "Getting a quote…" : "Get Jupiter quote"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="lt-button primary large"
                  onClick={() => sign(prepared)}
                  disabled={stage.name === "signing" || stage.name === "sending" || expired}
                >
                  {stage.name === "signing" || stage.name === "sending" ? (
                    <CircleNotchIcon size={18} className="lt-spin" aria-hidden />
                  ) : (
                    <PenNibIcon size={18} aria-hidden />
                  )}
                  {stage.name === "signing"
                    ? "Approve in your wallet…"
                    : stage.name === "sending"
                      ? "Sending to Solana…"
                      : "Sign and send"}
                </button>
                <button type="button" className="lt-button" onClick={quote} disabled={stage.name === "signing" || stage.name === "sending"}>
                  <ArrowClockwiseIcon size={16} aria-hidden /> New quote
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
