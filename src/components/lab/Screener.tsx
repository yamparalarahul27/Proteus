"use client";

import { useRef, useState } from "react";
import { shortMint } from "@/lib/lab/api";
import { compact, price, type ScreenToken } from "@/lib/lab/mock-data";
import {
  SCREEN_CHECKS,
  SCREEN_PAGE,
  blockers,
  checkResults,
  checkText,
  findToken,
  heldMints,
  screenRows,
  screenVerdict,
  type BlockerKey,
  type CheckKey,
  type ScreenVerdict,
} from "@/lib/lab/plan";
import { useLab } from "./context";
import { Change, CopyButton, EmptyState, type Icon, InfoTip, Num, Page, Panel, SearchBox, Segmented, SidePanel, Solana, Tag, TokenName, useQueryState } from "./ui";
import { ArrowLeftIcon, ArrowRightIcon, BinocularsIcon, CaretRightIcon, ChartBarIcon, CheckIcon, DotsThreeCircleIcon, DropIcon, FunnelIcon, KeyIcon, PlantIcon, ProhibitIcon, QuestionIcon, ScalesIcon, ShieldCheckIcon, ShieldWarningIcon, SnowflakeIcon, XIcon } from "./icons";

export const CHECK_ICONS: Record<CheckKey, Icon> = {
  liquidity: DropIcon,
  volume: ChartBarIcon,
  age: PlantIcon,
  mint: KeyIcon,
  freeze: SnowflakeIcon,
  price: ScalesIcon,
};
const BLOCKER_ICONS: Record<BlockerKey, Icon> = {
  ...CHECK_ICONS,
  excluded: ProhibitIcon,
  unchecked: QuestionIcon,
  other: DotsThreeCircleIcon,
};

const utcClock = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }).format(new Date(at));

const RESULT_ICON: Record<ScreenVerdict["kind"], Icon> = {
  passed: CheckIcon,
  excluded: ProhibitIcon,
  failed: XIcon,
  unchecked: XIcon,
  rejected: XIcon,
};

/** Passed, Excluded or Rejected, as the backend decided. */
export function VerdictTag({ verdict }: { verdict: ScreenVerdict }) {
  return (
    <Tag tone={verdict.tone} icon={RESULT_ICON[verdict.kind]}>
      {verdict.label}
    </Tag>
  );
}

/**
 * Six small icons, one per check, coloured by result. A token excluded by
 * policy shows that instead, so its checks never read as a green pass.
 */
export function CheckDots({ token }: { token: ScreenToken }) {
  const results = checkResults(token);
  if (screenVerdict(token).kind === "excluded")
    return (
      <span className="lt-checks lt-checks-excluded" role="img" aria-label="Excluded by policy">
        <ProhibitIcon size={14} weight="bold" aria-hidden />
        Excluded by policy
      </span>
    );
  return (
    <span className="lt-checks" role="list" aria-label="Safety checks">
      {SCREEN_CHECKS.map((c) => {
        const CIcon = CHECK_ICONS[c.key];
        const r = results[c.key];
        return (
          <span
            key={c.key}
            role="listitem"
            className={r === null ? "unknown" : r ? "pass" : "fail"}
            title={`${c.label}: ${r === null ? "not checked" : r ? "passed" : "failed"}`}
            aria-label={`${c.label} ${r === null ? "not checked" : r ? "passed" : "failed"}`}
          >
            <CIcon size={14} weight={r === false ? "fill" : "regular"} aria-hidden />
          </span>
        );
      })}
    </span>
  );
}

/** A live screen counts in the thousands: 13,461, not 13461. */
const grouped = (n: number) => n.toLocaleString("en-US");

export function Screener() {
  const { tokens, live, screenAt, positions } = useLab();
  const { params, set, reset } = useQueryState();
  const passed = tokens.filter((t) => t.passed);
  const asked = params.get("result");
  const result = asked === "passed" || asked === "rejected" ? asked : "all";
  const q = params.get("q") || "";
  // Links name a token by mint: symbols repeat.
  const selected = findToken(tokens, params.get("token"));
  const rows = screenRows(tokens, result, q);
  // A live screen holds thousands of tokens, so the list draws one page at a
  // time. A new filter or search starts again from the first page, and a
  // refresh that shortens the list keeps the page inside it.
  const view = `${result}|${q}`;
  const [page, setPage] = useState({ view, start: 0 });
  const last = Math.max(0, Math.ceil(rows.length / SCREEN_PAGE) - 1) * SCREEN_PAGE;
  const start = Math.min(page.view === view ? page.start : 0, last);
  const list = useRef<HTMLElement>(null);
  const turn = (to: number) => {
    setPage({ view, start: to });
    list.current?.scrollIntoView({ block: "start" });
  };
  const held = heldMints(positions);
  const blocked = blockers(tokens);
  const max = Math.max(tokens.length, 1);
  const funnel = [
    { label: "Screened", count: tokens.length, note: "trending on CoinGecko" },
    { label: "Passed every check", count: passed.length, note: "eligible to buy" },
    { label: "Held now", count: passed.filter((t) => held.has(t.mint)).length, note: "in an open position" },
  ];

  return (
    <Page
      title="Screener"
      sub={
        live
          ? screenAt
            ? `Latest screen at ${utcClock(screenAt)} UTC`
            : "No screen has run yet"
          : "Every trending token faces six safety checks before a strategy can buy"
      }
    >
      <div className="lt-screen-top">
        <Panel title="From trending to tradable" icon={FunnelIcon}>
          <ol className="lt-funnel">
            {funnel.map((f) => (
              <li key={f.label}>
                <span className="lt-funnel-bar" style={{ width: `${Math.max((f.count / max) * 100, 4)}%` }} />
                <Num className="lg">{grouped(f.count)}</Num>
                <span>
                  <strong>{f.label}</strong>
                  <small>{f.note}</small>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel
          title="What blocks tokens"
          icon={ShieldWarningIcon}
          hint="A token is rejected if it fails any check, if a check can’t run, or if it is on the do-not-trade list. Passing is an eligibility check, not a promise that a token is safe or sellable."
        >
          {blocked.length ? (
            <ul className="lt-blockers">
              {blocked.map((b) => {
                const BIcon = BLOCKER_ICONS[b.key];
                return (
                  <li key={b.key}>
                    <BIcon size={17} aria-hidden />
                    <span>{b.label}</span>
                    <span className="lt-blocker-bar">
                      <i style={{ width: `${(b.count / max) * 100}%` }} />
                    </span>
                    <Num>{grouped(b.count)}</Num>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={ShieldCheckIcon} title="Nothing blocked">
              Every screened token passed the screen.
            </EmptyState>
          )}
        </Panel>
      </div>

      <ul className="lt-check-legend" aria-label="The six checks">
        {SCREEN_CHECKS.map((c) => {
          const CIcon = CHECK_ICONS[c.key];
          return (
            <li key={c.key}>
              <CIcon size={17} aria-hidden />
              <span>
                <strong>{c.label}</strong>
                <small>{c.rule}</small>
              </span>
            </li>
          );
        })}
      </ul>

      <div className="lt-toolbar">
        <Segmented
          label="Screen result"
          value={result}
          onChange={(v) => set({ result: v })}
          options={[
            { value: "all", label: "All", count: tokens.length },
            { value: "passed", label: "Passed", count: passed.length },
            { value: "rejected", label: "Rejected", count: tokens.length - passed.length },
          ]}
        />
        <SearchBox value={q} onChange={(v) => set({ q: v })} />
      </div>

      <section ref={list} className="lt-panel flush lt-screen-table" aria-label="Screened tokens" data-tour="screener">
        {rows.length ? (
          <>
          <ul className="lt-rows" data-kubai-still>
            <li className="lt-row-head lt-token-row" aria-hidden>
              <span>Token</span>
              <span>Price · 24h</span>
              <span>Liquidity</span>
              <span>Volume</span>
              <span>Checks</span>
              <span>Result</span>
            </li>
            {rows.slice(start, start + SCREEN_PAGE).map((t) => {
              const verdict = screenVerdict(t);
              return (
                <li key={t.mint}>
                  <button
                    type="button"
                    className="lt-row lt-token-row"
                    onClick={() => set({ token: t.mint })}
                    aria-label={`${t.symbol} ${t.name}: ${verdict.passed ? "passed every check" : `${verdict.label.toLowerCase()}, ${t.reasons.join(", ")}`}`}
                  >
                    <TokenName symbol={t.symbol} image={t.image} name={t.name} />
                    <span className="lt-num-cell">
                      <Num>{price(t.price)}</Num>
                      <small>
                        <Change value={t.change} percent />
                      </small>
                    </span>
                    <Num className="lt-hide-sm">{compact(t.liquidity)}</Num>
                    <Num className="lt-hide-sm">{compact(t.volume)}</Num>
                    <CheckDots token={t} />
                    <span className="lt-result">
                      <VerdictTag verdict={verdict} />
                    </span>
                    <CaretRightIcon size={16} className="lt-row-caret" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.length > SCREEN_PAGE && (
            <div className="lt-stops-pager lt-rows-pager">
              <span className="lt-num" aria-live="polite">
                {grouped(start + 1)} to {grouped(Math.min(start + SCREEN_PAGE, rows.length))} of {grouped(rows.length)}
              </span>
              <button
                type="button"
                className="lt-icon-button"
                aria-label="Previous tokens"
                disabled={start === 0}
                onClick={() => turn(Math.max(0, start - SCREEN_PAGE))}
              >
                <ArrowLeftIcon size={16} aria-hidden />
              </button>
              <button
                type="button"
                className="lt-icon-button"
                aria-label="Next tokens"
                disabled={start + SCREEN_PAGE >= rows.length}
                onClick={() => turn(start + SCREEN_PAGE)}
              >
                <ArrowRightIcon size={16} aria-hidden />
              </button>
            </div>
          )}
          </>
        ) : tokens.length ? (
          <EmptyState
            icon={FunnelIcon}
            title={q ? `No token matches “${q}”` : "No tokens with this result"}
            action={
              <button type="button" className="lt-button" onClick={reset}>
                Clear filters
              </button>
            }
          >
            Search by symbol or name, or switch to All.
          </EmptyState>
        ) : (
          <EmptyState icon={BinocularsIcon} title="No screen has run yet">
            The screener checks CoinGecko’s trending <Solana /> pools every few minutes. Results
            appear here after the first run.
          </EmptyState>
        )}
      </section>

      <SidePanel
        open={!!selected}
        onClose={() => set({ token: null })}
        icon={ShieldCheckIcon}
        title={selected ? `${selected.symbol} safety checks` : "Safety checks"}
        sub={live ? "From the latest screen run" : "Sample token, not a real asset"}
      >
        {selected && <TokenDetail token={selected} live={live} />}
      </SidePanel>
    </Page>
  );
}

const CALLOUT_ICON: Record<ScreenVerdict["kind"], Icon> = {
  passed: ShieldCheckIcon,
  excluded: ProhibitIcon,
  failed: ShieldWarningIcon,
  unchecked: QuestionIcon,
  rejected: ShieldWarningIcon,
};

function TokenDetail({ token: t, live }: { token: ScreenToken; live: boolean }) {
  const results = checkResults(t);
  const verdict = screenVerdict(t);
  const CalloutIcon = CALLOUT_ICON[verdict.kind];
  // Live tokens show their mint first, so two tokens with one symbol stay
  // apart even when a long name is cut short.
  const mint = shortMint(t.mint);
  const sub = !live ? (
    t.name
  ) : (
    <span title={t.mint}>{t.name === mint ? mint : `${mint} · ${t.name}`}</span>
  );
  return (
    <div className="lt-detail">
      <div className="lt-detail-hero">
        <TokenName symbol={t.symbol} image={t.image} sub={sub} size={40} />
        <VerdictTag verdict={verdict} />
      </div>
      <p className="lt-address">
        <span>Token address</span>
        <code title={t.mint}>{mint}</code>
        <CopyButton value={t.mint} label={`${t.symbol} token address`} />
      </p>
      <div className="lt-detail-pnl">
        <Num className="xl">{price(t.price)}</Num>
        <span>
          <Change value={t.change} percent /> in 24h
        </span>
      </div>
      <p className={`lt-callout ${verdict.calloutTone}`}>
        <CalloutIcon size={18} aria-hidden />
        <span>{verdict.summary}</span>
      </p>
      {!verdict.passed && t.reasons.length > 0 && (
        <ul className="lt-reason-chips" aria-label="Reasons from the screen">
          {t.reasons.map((r) => (
            <li key={r}>
              <Tag tone={verdict.tone}>{r}</Tag>
            </li>
          ))}
        </ul>
      )}
      <ul className="lt-check-list">
        {SCREEN_CHECKS.map((c) => {
          const CIcon = CHECK_ICONS[c.key];
          const r = results[c.key];
          return (
            <li key={c.key} className={r === null ? "unknown" : r ? "pass" : "fail"}>
              <span className="lt-check-icon">
                <CIcon size={18} aria-hidden />
              </span>
              <span>
                <strong>{c.label}</strong>
                <small>{c.rule}</small>
              </span>
              <span className="lt-num">{checkText(t, c.key)}</span>
              <span className="lt-check-state" aria-label={r === null ? "Not checked" : r ? "Passed" : "Failed"}>
                {r === null ? (
                  <QuestionIcon size={16} weight="bold" aria-hidden />
                ) : r ? (
                  <CheckIcon size={16} weight="bold" aria-hidden />
                ) : (
                  <XIcon size={16} weight="bold" aria-hidden />
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="lt-note">
        <InfoTip>Mint authority lets someone create more tokens. Freeze authority lets someone lock holders’ tokens. Both should be revoked.</InfoTip>
        A pass means the token is eligible, not that it is safe or easy to sell.
      </p>
    </div>
  );
}
