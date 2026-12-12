// Daily journal proofs: data source and in-browser verification.
// The hashing mirrors backend/src/journal/canonical.ts and proof.ts exactly,
// so anyone can recompute a day's digest from the public journal rows.
import {
  journalResponseSchema,
  proofsResponseSchema,
} from "@lab-contract/schemas";
import type { JournalEvent, Proof } from "@lab-contract/api";
import proofFixtures from "@lab-contract/fixtures/proofs.json";
import journalFixtures from "@lab-contract/fixtures/journal.json";
import { labConfig } from "./source";

export type { JournalEvent, Proof };

/** Backend origin, for example https://api.example.com. Unset → sample fixtures. */
export const labApiUrl = labConfig().apiUrl;

// Sample mode uses the backend's own contract fixtures, which are a real,
// self-consistent pair: the journal rows hash to the proof's digest.
export const sampleProofs: Proof[] = proofsResponseSchema.parse(proofFixtures);
const sampleRows: JournalEvent[] = journalResponseSchema.parse(journalFixtures);

export function sampleRowsFor(day: string): JournalEvent[] {
  return sampleRows.filter((row) => row.at.slice(0, 10) === day);
}

async function getJson<T>(
  url: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { accept: "application/json" } });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Could not reach the Long-Tail Lab API.");
  }
  if (!response.ok) {
    throw new Error(`The Long-Tail Lab API answered HTTP ${response.status}.`);
  }
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) {
    throw new Error("The Long-Tail Lab API returned data in an unexpected shape.");
  }
  return parsed.data;
}

export async function fetchProofs(
  base: string,
  signal?: AbortSignal,
): Promise<Proof[]> {
  return getJson(`${base}/api/proofs`, proofsResponseSchema, signal);
}

export async function fetchProofRows(
  base: string,
  day: string,
  signal?: AbortSignal,
): Promise<JournalEvent[]> {
  const url = `${base}/api/proofs/${encodeURIComponent(day)}/rows`;
  return getJson(url, journalResponseSchema, signal);
}

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${sortedJson(object[key])}`)
      .join(",")}}`;
  }
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError("Expected a JSON value in a journal row");
  return json;
}

export function canonicalRow({
  seq,
  at,
  kind,
  book_id,
  position_id,
  payload,
}: JournalEvent): string {
  if (!Number.isSafeInteger(seq)) {
    throw new RangeError("Journal sequence exceeds the safe integer range");
  }
  return sortedJson({
    seq,
    at: new Date(at).toISOString(),
    kind,
    book_id,
    position_id,
    payload,
  });
}

export type DayHash = {
  sha256: string;
  rowCount: number;
  firstSeq: number | null;
  lastSeq: number | null;
};

export async function hashDay(rows: readonly JournalEvent[]): Promise<DayHash> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("This browser can only compute SHA-256 on an HTTPS page.");
  }
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);
  const text = ordered.map(canonicalRow).join("\n");
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return {
    sha256,
    rowCount: ordered.length,
    firstSeq: ordered.length ? ordered[0].seq : null,
    lastSeq: ordered.length ? ordered[ordered.length - 1].seq : null,
  };
}

export function memoText(
  day: string,
  { sha256, rowCount, firstSeq, lastSeq }: DayHash,
): string {
  const seq = rowCount === 0 ? "none" : `${firstSeq}-${lastSeq}`;
  return `LTL proof v1 ${day} sha256=${sha256} rows=${rowCount} seq=${seq}`;
}

export type Verification = {
  ok: boolean;
  recomputed: DayHash;
  expectedMemo: string;
  differences: string[];
};

export function compareProof(proof: Proof, recomputed: DayHash): Verification {
  const expectedMemo = memoText(proof.day, recomputed);
  const differences: string[] = [];
  if (recomputed.sha256 !== proof.sha256) {
    differences.push("The recomputed SHA-256 differs from the published hash.");
  }
  if (recomputed.rowCount !== proof.row_count) {
    differences.push(
      `The day has ${recomputed.rowCount} public rows, but the proof covers ${proof.row_count}.`,
    );
  }
  if (
    recomputed.firstSeq !== proof.first_seq ||
    recomputed.lastSeq !== proof.last_seq
  ) {
    differences.push("The journal sequence range differs from the proof.");
  }
  if (proof.memo !== expectedMemo) {
    differences.push("The published Memo text differs from the recomputed one.");
  }
  return { ok: differences.length === 0, recomputed, expectedMemo, differences };
}

export async function verifyProof(
  proof: Proof,
  rows: readonly JournalEvent[],
): Promise<Verification> {
  return compareProof(proof, await hashDay(rows));
}

export type ProofStep = {
  key: "rows" | "hash" | "memo" | "chain";
  /** "skipped" marks a check this page did not run. */
  state: "ok" | "bad" | "skipped";
  label: string;
};

/**
 * What a verification in the browser establishes, as two separate facts: did
 * the journal hash match, and what does the API say about posting it on
 * Solana. The browser never reads the chain (the CLI can), so nothing here
 * claims a chain check.
 */
export type ProofClaim = {
  hash: { matches: boolean; label: string; detail: string; tone: "positive" | "negative" };
  posting: {
    state: Proof["status"];
    label: string;
    detail: string;
    tone: "brand" | "warning" | "negative";
  };
  chainChecked: false;
  steps: ProofStep[];
};

const POSTING: Record<Proof["status"], Omit<ProofClaim["posting"], "state">> = {
  pending: {
    label: "Solana posting pending",
    detail: "The hash isn’t on Solana yet, so there is no Memo to compare.",
    tone: "warning",
  },
  posted: {
    label: "Posted on Solana",
    detail: "The API lists a Memo transaction. This page didn’t read the chain.",
    tone: "brand",
  },
  failed: {
    label: "Solana posting failed",
    detail: "The Memo wasn’t posted. The proof job retries it.",
    tone: "negative",
  },
};

export function proofClaim(proof: Proof, verification: Verification): ProofClaim {
  const { recomputed, expectedMemo } = verification;
  const matches = recomputed.sha256 === proof.sha256;
  const memoSame = proof.memo === expectedMemo;
  const n = recomputed.rowCount;
  const range =
    recomputed.firstSeq === null
      ? ""
      : recomputed.firstSeq === recomputed.lastSeq
        ? ` (#${recomputed.firstSeq})`
        : ` (#${recomputed.firstSeq} to #${recomputed.lastSeq})`;
  return {
    hash: matches
      ? {
          matches,
          label: "Journal hash matches",
          detail: `${n} journal ${n === 1 ? "row hashes" : "rows hash"} to the published SHA-256.`,
          tone: "positive",
        }
      : {
          matches,
          label: "Journal hash doesn’t match",
          detail: "The public journal rows don’t reproduce the published SHA-256.",
          tone: "negative",
        },
    posting: { state: proof.status, ...POSTING[proof.status] },
    chainChecked: false,
    steps: [
      { key: "rows", state: "ok", label: `Fetched ${n} public ${n === 1 ? "row" : "rows"}${range}` },
      {
        key: "hash",
        state: matches ? "ok" : "bad",
        label: `Recomputed SHA-256 ${matches ? "matches" : "differs"}`,
      },
      {
        key: "memo",
        state: memoSame ? "ok" : "bad",
        label: `Memo text from the API ${memoSame ? "matches" : "differs"}`,
      },
      {
        key: "chain",
        state: "skipped",
        label:
          proof.status === "posted"
            ? "Memo on Solana not read here: compare it on Solscan or from a terminal"
            : "Nothing on Solana to read yet",
      },
    ],
  };
}

/** Newest day first, as the API promises; sorted again defensively. */
export function sortProofs(proofs: readonly Proof[]): Proof[] {
  return [...proofs].sort((a, b) => b.day.localeCompare(a.day));
}

export function proofSummary(proofs: readonly Proof[]) {
  const posted = sortProofs(proofs).filter((p) => p.status === "posted");
  return {
    posted: posted.length,
    open: proofs.length - posted.length,
    rows: posted.reduce((sum, p) => sum + p.row_count, 0),
    latest: posted.length ? posted[0].day : null,
    first: posted.length ? posted[posted.length - 1].day : null,
  };
}

export const proofStatus = {
  posted: { label: "Posted", tone: "positive", note: "Memo confirmed on Solana" },
  pending: { label: "Pending", tone: "warning", note: "Memo not confirmed yet" },
  failed: { label: "Failed", tone: "negative", note: "The proof job retries it" },
} as const;

export const proofDay = (day: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00.000Z`));

export const shortHash = (value: string, size = 12) =>
  value.length > size ? `${value.slice(0, size)}…` : value;

export const seqRange = ({ first_seq, last_seq }: Proof) =>
  first_seq === null
    ? "No rows"
    : first_seq === last_seq
      ? `#${first_seq}`
      : `#${first_seq} to #${last_seq}`;
