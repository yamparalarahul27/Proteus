"use client";

import { useEffect, useState } from "react";
import { SealCheckIcon } from "@phosphor-icons/react/dist/csr/SealCheck";
import { SealWarningIcon } from "@phosphor-icons/react/dist/csr/SealWarning";
import { NotebookIcon } from "@phosphor-icons/react/dist/csr/Notebook";
import { FingerprintIcon } from "@phosphor-icons/react/dist/csr/Fingerprint";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { TerminalWindowIcon } from "@phosphor-icons/react/dist/csr/TerminalWindow";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { XCircleIcon } from "@phosphor-icons/react/dist/csr/XCircle";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import {
  fetchProofRows,
  fetchProofs,
  labApiUrl,
  proofClaim,
  proofDay,
  proofStatus,
  proofSummary,
  sampleProofs,
  sampleRowsFor,
  seqRange,
  shortHash,
  sortProofs,
  verifyProof,
  type Proof,
  type Verification,
} from "@/lib/lab/proofs";
import { CopyButton, EmptyState, Num, Page, Panel, SidePanel, Tag } from "./ui";
import { ArrowUpRightMotion, FingerprintMotion, RotateCwMotion } from "./motion-icons";

export type ProofSource =
  | { status: "sample"; proofs: Proof[] }
  | { status: "loading"; proofs: Proof[] }
  | { status: "live"; proofs: Proof[]; loadedAt: string }
  | { status: "error"; proofs: Proof[]; message: string };

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Unknown error";

export function useProofs() {
  const [source, setSource] = useState<ProofSource>(() =>
    labApiUrl
      ? { status: "loading", proofs: [] }
      : { status: "sample", proofs: sortProofs(sampleProofs) },
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!labApiUrl) return;
    const controller = new AbortController();
    fetchProofs(labApiUrl, controller.signal).then(
      (proofs) =>
        setSource({
          status: "live",
          proofs: sortProofs(proofs),
          loadedAt: new Date().toISOString(),
        }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setSource({ status: "error", proofs: [], message: errorText(error) });
      },
    );
    return () => controller.abort();
  }, [attempt]);
  const retry = () => {
    setSource({ status: "loading", proofs: [] });
    setAttempt((n) => n + 1);
  };
  return { source, retry };
}

const STATUS_ICON = {
  posted: SealCheckIcon,
  pending: HourglassIcon,
  failed: SealWarningIcon,
} as const;

/** Posting state as the API reports it. No seal or check: this page doesn't read the chain. */
const POSTING_ICON = {
  posted: PaperPlaneTiltIcon,
  pending: HourglassIcon,
  failed: SealWarningIcon,
} as const;

/** The last `count` UTC days ending at the newest proof, oldest first. */
function streakDays(proofs: Proof[], count: number) {
  if (!proofs.length) return [];
  const end = Date.parse(`${proofs[0].day}T00:00:00Z`);
  const byDay = new Map(proofs.map((p) => [p.day, p]));
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, proof: byDay.get(day) ?? null };
  });
}

/** Days as squares: sealed, pending, failed or missing. */
export function ProofStreak({
  proofs,
  count = 14,
  onPick,
}: {
  proofs: Proof[];
  count?: number;
  onPick?: (proof: Proof) => void;
}) {
  const days = streakDays(proofs, count);
  return (
    <ol className="lt-streak" aria-label="Proof status by UTC day">
      {days.map(({ day, proof }) => {
        const label = `${proofDay(day)}: ${proof ? proofStatus[proof.status].label : "No proof"}`;
        const cls = `lt-streak-day ${proof?.status ?? "none"}`;
        return (
          <li key={day}>
            {proof && onPick ? (
              <button type="button" className={cls} title={label} aria-label={label} onClick={() => onPick(proof)}>
                {proof.status === "posted" && <CheckIcon size={11} weight="bold" aria-hidden />}
              </button>
            ) : (
              <span className={cls} title={label} aria-label={label} role="img">
                {proof?.status === "posted" && <CheckIcon size={11} weight="bold" aria-hidden />}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

type Check =
  | { state: "checking" }
  | { state: "done"; result: Verification }
  | { state: "error"; message: string };

export function Proofs() {
  const { source, retry } = useProofs();
  const [selected, setSelected] = useState<Proof | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const summary = proofSummary(source.proofs);

  async function verify(proof: Proof) {
    setSelected(proof);
    setCheck({ state: "checking" });
    try {
      const rows =
        source.status === "live" && labApiUrl
          ? await fetchProofRows(labApiUrl, proof.day)
          : sampleRowsFor(proof.day);
      setCheck({ state: "done", result: await verifyProof(proof, rows) });
    } catch (error) {
      setCheck({ state: "error", message: errorText(error) });
    }
  }

  return (
    <Page
      title="Proofs"
      sub="Each UTC day the full trade journal is hashed and the hash is posted on Solana. Check any day yourself."
      actions={
        source.status === "sample" ? (
          <Tag tone="warning">Sample proof</Tag>
        ) : source.status === "live" ? (
          <Tag tone="positive">Live</Tag>
        ) : null
      }
    >
      <div className="lt-proof-top">
        <Panel title="Sealed days" icon={CalendarBlankIcon}>
          <div className="lt-proof-summary">
            <div>
              <Num className="xl">{summary.posted}</Num>
              <span>
                {summary.posted === 1 ? "day" : "days"} sealed
                {summary.first ? ` since ${proofDay(summary.first)}` : ""}
              </span>
            </div>
            <div>
              <Num className="lg">{summary.rows.toLocaleString("en-US")}</Num>
              <span>journal rows covered</span>
            </div>
            {summary.open > 0 && (
              <div>
                <Num className="lg">{summary.open}</Num>
                <span>pending or failed</span>
              </div>
            )}
          </div>
          <ProofStreak proofs={source.proofs} onPick={verify} />
        </Panel>
        <Panel title="How a day is sealed" icon={FingerprintIcon}>
          <ol className="lt-flow">
            <li>
              <NotebookIcon size={20} aria-hidden />
              <strong>Record</strong>
              <span>Every screen, entry and exit is a journal row.</span>
            </li>
            <li>
              <FingerprintIcon size={20} aria-hidden />
              <strong>Hash</strong>
              <span>At 00:05 UTC the day’s rows become one SHA-256.</span>
            </li>
            <li>
              <SealCheckIcon size={20} aria-hidden />
              <strong>Seal</strong>
              <span>The hash is posted as a Solana memo. It can’t be edited.</span>
            </li>
          </ol>
        </Panel>
      </div>

      <Panel title="Days" icon={SealCheckIcon}>
        {source.status === "loading" ? (
          <EmptyState icon={CircleNotchIcon} title="Loading proofs…" />
        ) : source.status === "error" ? (
          <EmptyState
            icon={SealWarningIcon}
            tone="negative"
            title="Proofs didn’t load"
            action={
              <button type="button" className="lt-button" onClick={retry}>
                <RotateCwMotion size={16} /> Try again
              </button>
            }
          >
            {source.message}
          </EmptyState>
        ) : !source.proofs.length ? (
          <EmptyState icon={HourglassIcon} title="No day has closed yet">
            The first proof is posted at 00:05 UTC after the first full day of trading.
            It will appear here with its Solana transaction.
          </EmptyState>
        ) : (
          <ul className="lt-rows">
            {source.proofs.map((proof) => {
              const StatusIcon = STATUS_ICON[proof.status];
              const status = proofStatus[proof.status];
              return (
                <li key={proof.day} className="lt-row lt-proof-row">
                  <span className="lt-proof-day">
                    <StatusIcon size={20} weight="duotone" aria-hidden className={status.tone} />
                    <span>
                      <strong>{proofDay(proof.day)}</strong>
                      <small>
                        {proof.row_count} {proof.row_count === 1 ? "row" : "rows"} · {seqRange(proof)}
                      </small>
                    </span>
                  </span>
                  <span className="lt-hash-copy">
                    <code className="lt-hash" title={proof.sha256}>
                      {shortHash(proof.sha256, 16)}
                    </code>
                    <CopyButton value={proof.sha256} label={`hash for ${proofDay(proof.day)}`} />
                  </span>
                  <Tag tone={status.tone}>{status.label}</Tag>
                  {proof.explorer_url ? (
                    <a className="lt-text-link" href={proof.explorer_url} target="_blank" rel="noreferrer">
                      Solscan <ArrowUpRightMotion size={14} />
                    </a>
                  ) : (
                    <span className="lt-muted">{proof.tx_signature ? "Not confirmed" : "Not posted"}</span>
                  )}
                  <button type="button" className="lt-button small" onClick={() => verify(proof)}>
                    <FingerprintMotion size={15} /> Verify
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <SidePanel
        open={!!selected}
        onClose={() => setSelected(null)}
        icon={FingerprintIcon}
        title={selected ? `Verify ${proofDay(selected.day)}` : "Verify"}
        sub="Your browser recomputes the hash from the public journal."
        wide
      >
        {selected && check && <Verify proof={selected} check={check} source={source} />}
      </SidePanel>
    </Page>
  );
}

function Verify({ proof, check, source }: { proof: Proof; check: Check; source: ProofSource }) {
  const cli = `npm --prefix backend run verify:proof -- ${proof.day}${source.status === "live" && labApiUrl ? ` ${labApiUrl}` : ""}`;
  if (check.state === "checking")
    return <EmptyState icon={CircleNotchIcon} title="Hashing the journal…" />;
  if (check.state === "error")
    return (
      <EmptyState icon={SealWarningIcon} tone="warning" title="Couldn’t verify this day">
        {check.message}
      </EmptyState>
    );
  const { ok, recomputed, expectedMemo, differences } = check.result;
  const claim = proofClaim(proof, check.result);
  const PostingIcon = POSTING_ICON[proof.status];
  return (
    <div className="lt-verify">
      <div className="lt-proof-facts">
        <div className={`lt-proof-fact ${claim.hash.tone}`}>
          {claim.hash.matches ? (
            <CheckCircleIcon size={26} weight="fill" aria-hidden />
          ) : (
            <XCircleIcon size={26} weight="fill" aria-hidden />
          )}
          <div>
            <strong>{claim.hash.label}</strong>
            <span>{claim.hash.detail}</span>
          </div>
        </div>
        <div className={`lt-proof-fact ${claim.posting.tone}`}>
          <PostingIcon size={26} weight="fill" aria-hidden />
          <div>
            <strong>{claim.posting.label}</strong>
            <span>{claim.posting.detail}</span>
          </div>
        </div>
      </div>
      <ol className="lt-verify-steps">
        {claim.steps.map((step) => (
          <li key={step.key} className={step.state}>
            {step.state === "ok" ? (
              <CheckIcon size={14} weight="bold" aria-hidden />
            ) : step.state === "bad" ? (
              <XIcon size={14} weight="bold" aria-hidden />
            ) : (
              <MinusIcon size={14} weight="bold" aria-hidden />
            )}
            <span className="lt-sr">{step.state === "ok" ? "Done: " : step.state === "bad" ? "Failed: " : "Not checked: "}</span>
            {step.label}
          </li>
        ))}
      </ol>
      {!ok && (
        <ul className="lt-diffs">
          {differences.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      <dl className="lt-codes">
        <dt>Published SHA-256</dt>
        <dd>
          <code>{proof.sha256}</code>
          <CopyButton value={proof.sha256} label="published hash" />
        </dd>
        <dt>Recomputed in your browser</dt>
        <dd>
          <code>{recomputed.sha256}</code>
          <CopyButton value={recomputed.sha256} label="recomputed hash" />
        </dd>
        <dt>{proof.status === "posted" ? "Memo on Solana should read" : "Memo will read"}</dt>
        <dd>
          <code>{expectedMemo}</code>
          <CopyButton value={expectedMemo} label="memo text" />
        </dd>
      </dl>
      {proof.explorer_url && (
        <a className="lt-button" href={proof.explorer_url} target="_blank" rel="noreferrer">
          Compare with the memo on Solscan <ArrowUpRightMotion size={15} />
        </a>
      )}
      <div className="lt-cli">
        <span>
          <TerminalWindowIcon size={16} aria-hidden /> Or check from a terminal
        </span>
        <span className="lt-cli-line">
          <code>{cli}</code>
          <CopyButton value={cli} label="command" />
        </span>
      </div>
    </div>
  );
}
