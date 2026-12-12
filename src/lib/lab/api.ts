import { z } from "zod";
import type {
  BookDetail,
  ExitReason,
  PositionDetail,
  Proof,
  RegimeSnapshot,
  ScreenRow,
  TokenDetail,
} from "@lab-contract/api";
import {
  bookDetailSchema,
  booksResponseSchema,
  healthSchema,
  positionDetailSchema,
  positionsResponseSchema,
  proofsResponseSchema,
  regimeResponseSchema,
  screenerResponseSchema,
} from "@lab-contract/schemas";
import { books, type Book, type Position, type ScreenToken } from "./mock-data";

export type LabBook = Book & { recipe?: string; impactCapPct?: number };
export type LabPosition = Position & {
  tokenName?: string;
  quantity?: number;
  initialStop?: number;
  closesBy?: string;
  trailArmed?: boolean;
};
export type LabToken = ScreenToken & { mint?: string; passed?: boolean };
export type LabRegime = {
  state: RegimeSnapshot["state"];
  solPrice: number;
  solAverage: number;
  breadthPct: number;
  breadthCount: number;
};
export type LabProof = {
  day: string;
  shortHash: string;
  solscanUrl: string | null;
};

const exitLabels: Record<ExitReason, string> = {
  STOP: "Stop hit",
  TRAIL: "Trailing stop",
  TIME: "Time limit",
  KILL: "Kill switch",
  MANUAL: "Manual",
};
const screenLabels = new Map([
  ["EXCLUDED", "Excluded token"],
  ["NO_POOL", "No liquidity pool"],
  ["LOW_LIQUIDITY", "Low liquidity"],
  ["LOW_VOLUME", "Low volume"],
  ["TOO_NEW", "Pool too young"],
  ["AUTHORITY_UNKNOWN", "Authority status unknown"],
  ["MINT_AUTHORITY", "Mint authority active"],
  ["FREEZE_AUTHORITY", "Freeze authority active"],
  ["NO_PRICE", "No reference price"],
  ["PRICE_GAP", "Price gap over 2%"],
]);
const numericParam = z.union([
  z.number(),
  z
    .string()
    .regex(/^-?\d+(?:\.\d+)?$/)
    .transform(Number)
    .pipe(z.number()),
]);

function knownBook(id: string) {
  const book = books.find((book) => book.id === id);
  if (!book) throw new Error(`Unknown Lab book ${id}`);
  return book;
}

function mapBook(detail: BookDetail): LabBook {
  const copy = knownBook(detail.id);
  const { params, risk } = detail;
  return {
    ...copy,
    recipe: detail.recipe,
    stopPct: numericParam.parse(params.stop_pct),
    holdDays: numericParam.parse(params.max_hold_hours) / 24,
    risk: Number(risk.risk_per_trade_usd),
    pot: Number(risk.pot_usd),
    maxSlots: risk.max_open,
    dailyBrake: Number(risk.daily_loss_limit_usd),
    impactCapPct: Number(risk.impact_cap_pct),
  };
}

export function mapPosition(position: PositionDetail): LabPosition {
  const buy = position.fills.find((fill) => fill.side === "buy");
  return {
    id: position.id,
    bookId: knownBook(position.book_id).id,
    symbol: position.token.symbol,
    tokenName: position.token.name,
    quantity: Number(position.qty),
    entry: Number(position.entry_price),
    mark: Number(
      position.status === "closed"
        ? (position.exit_price ?? position.last_price)
        : position.last_price,
    ),
    cost: Number(position.entry_cost_usd),
    fees: position.fills.reduce(
      (total, fill) => total + Number(fill.fee_usd),
      0,
    ),
    openedAt: position.opened_at,
    closedAt: position.closed_at ?? undefined,
    exitReason: position.exit_reason
      ? exitLabels[position.exit_reason]
      : undefined,
    high: Number(position.high_price),
    impact: buy ? Number(buy.price_impact_pct) : 0,
    initialStop: Number(position.stop_price),
    closesBy: position.closes_by,
    trailArmed: position.trail_armed,
  };
}

export function mapScreenToken(row: ScreenRow, detail?: TokenDetail): LabToken {
  const authorityKnown = !row.reasons.includes("AUTHORITY_UNKNOWN");
  return {
    mint: row.mint,
    passed: row.passed,
    symbol: row.symbol,
    name: detail?.name || row.symbol,
    price: Number(row.price_usd),
    liquidity: Number(row.liquidity_usd),
    volume: Number(row.volume_24h_usd),
    age: Number(row.pool_age_days),
    mintRevoked:
      detail?.mint_authority_revoked ??
      (authorityKnown && !row.reasons.includes("MINT_AUTHORITY")),
    freezeRevoked:
      detail?.freeze_authority_revoked ??
      (authorityKnown && !row.reasons.includes("FREEZE_AUTHORITY")),
    // The public response has neither the rolling 24h return nor the exact price gap.
    change: Number.NaN,
    gap: Number.NaN,
    reasons: row.reasons.map((code) => screenLabels.get(code) ?? code),
  };
}

export function mapProof(proof: Proof): LabProof {
  return {
    day: proof.day,
    shortHash: proof.sha256.slice(0, 12),
    solscanUrl: proof.tx_signature
      ? `https://solscan.io/tx/${encodeURIComponent(proof.tx_signature)}`
      : null,
  };
}

// Bound the fan-out from public position detail requests.
async function fetchDetails<T, R>(
  items: T[],
  fetchDetail: (item: T) => Promise<R>,
) {
  const results: R[] = [];
  for (let offset = 0; offset < items.length; offset += 8) {
    results.push(
      ...(await Promise.all(items.slice(offset, offset + 8).map(fetchDetail))),
    );
  }
  return results;
}

export function createLabApi(
  baseUrl: string,
  {
    fetcher = fetch,
    signal,
    closedPositions = new Map<string, LabPosition>(),
  }: {
    fetcher?: typeof fetch;
    signal?: AbortSignal;
    closedPositions?: Map<string, LabPosition>;
  } = {},
) {
  const base = baseUrl.replace(/\/+$/, "");
  async function get<T>(path: string, schema: z.ZodType<T>) {
    const response = await fetcher(`${base}${path}`, {
      cache: "no-store",
      signal,
    });
    if (!response.ok)
      throw new Error(`Lab request failed (${response.status}) for ${path}`);
    return schema.parse(await response.json());
  }

  return {
    async books() {
      const summaries = await get("/api/books", booksResponseSchema);
      return Promise.all(
        summaries.map(async ({ id }) => {
          const detail = await get(
            `/api/books/${encodeURIComponent(id)}`,
            bookDetailSchema,
          );
          if (detail.id !== id) throw new Error("Lab book ID mismatch");
          return mapBook(detail);
        }),
      );
    },
    async positions(status: "open" | "closed") {
      const ids = new Set<string>();
      let offset = 0;
      while (true) {
        const page = await get(
          `/api/positions?status=${status}&mode=paper&limit=200&offset=${offset}`,
          positionsResponseSchema,
        );
        for (const item of page.items) ids.add(item.id);
        offset += page.items.length;
        if (!page.items.length || offset >= page.total) break;
      }
      return fetchDetails([...ids], async (id) => {
        const cached =
          status === "closed" ? closedPositions.get(id) : undefined;
        if (cached) return cached;
        const detail = await get(
          `/api/positions/${encodeURIComponent(id)}`,
          positionDetailSchema,
        );
        const position = mapPosition(detail);
        if (detail.status === "closed") closedPositions.set(id, position);
        return position;
      });
    },
    async screener() {
      const { run_at, rows } = await get(
        "/api/screener",
        screenerResponseSchema,
      );
      return { runAt: run_at, tokens: rows.map((row) => mapScreenToken(row)) };
    },
    async regime(): Promise<LabRegime | null> {
      const { latest } = await get("/api/regime", regimeResponseSchema);
      return (
        latest && {
          state: latest.state,
          solPrice: Number(latest.sol_price),
          solAverage: Number(latest.sol_3d_avg),
          breadthPct: Number(latest.breadth_up_pct),
          breadthCount: latest.breadth_count,
        }
      );
    },
    health: () => get("/api/health", healthSchema),
    async proofs() {
      const proofs = await get("/api/proofs", proofsResponseSchema);
      return proofs.sort((a, b) => b.day.localeCompare(a.day)).map(mapProof);
    },
  };
}
