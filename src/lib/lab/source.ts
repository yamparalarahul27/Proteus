/**
 * Where the Lab dashboard's data comes from. Without NEXT_PUBLIC_LAB_API_URL
 * it is the fixture sample; with it, the live backend. A failed live load is
 * shown as an error and never falls back to fixtures.
 */
import { useEffect, useState } from "react";
import type {
  Fill as ApiFill,
  Position as ApiPosition,
  TokenDetail as ApiTokenDetail,
} from "@lab-contract/api";
import {
  createLabApi,
  mapBook,
  mapPosition,
  mapRegime,
  mapScreenRow,
  mapSources,
  type LabApi,
  type LabRegime,
  type LabSources,
} from "./api";
import {
  books as sampleBooks,
  positions as samplePositions,
  tokens as sampleTokens,
  DEMO_AT,
  DEMO_START,
  type Book,
  type Position,
  type ScreenToken,
} from "./mock-data";
import type { WalletView } from "./wallets";

export type LabStatus = "sample" | "loading" | "live" | "error";
export type LabData = {
  status: LabStatus;
  books: Book[];
  /** Positions in the wallet in view: paper unless the shell switched to live. */
  positions: Position[];
  /** The bot's live-wallet trades (backend mode `auto`); none in sample data. */
  livePositions: Position[];
  /** Which wallet `positions` and the books' pots describe; paper when unset. */
  view?: WalletView;
  tokens: ScreenToken[];
  regime: LabRegime;
  /** Time of the data shown: the sample instant, or the last live load. */
  asOf: string | null;
  /** Start of the equity record. */
  since: string;
  /** Time of the screen run behind `tokens`. */
  screenAt: string | null;
  /** Token names by symbol, for positions whose token is not in the screen. */
  names: Record<string, string>;
  /** When CoinGecko, Jupiter and the Solana RPC last answered the backend; null without one. */
  sources: LabSources | null;
};
export type LabConfig = { apiUrl: string | null; wsUrl: string | null };

export const REFRESH_MS = 30_000;
const WS_DEBOUNCE_MS = 1_000;
const DETAIL_CONCURRENCY = 6;

/** Client code reads only these two variables (INT-005). */
export function labConfig(
  apiUrl = process.env.NEXT_PUBLIC_LAB_API_URL,
  wsUrl = process.env.NEXT_PUBLIC_LAB_WS_URL,
): LabConfig {
  const api = apiUrl?.trim().replace(/\/+$/, "") || null;
  const ws = wsUrl?.trim() || null;
  return {
    apiUrl: api,
    wsUrl: ws ?? (api ? `${api.replace(/^http/, "ws")}/ws` : null),
  };
}

export const sampleRegime: LabRegime = {
  state: "RISK_ON",
  at: DEMO_AT,
  solPrice: 238.4,
  sol3dAvg: 231.2,
  breadthUp: 3,
  breadthCount: 4,
  breadthPct: 75,
  impactCapPct: 1,
  killSwitch: false,
};

export function sampleData(): LabData {
  return {
    status: "sample",
    books: sampleBooks,
    positions: samplePositions,
    livePositions: [],
    tokens: sampleTokens,
    regime: sampleRegime,
    asOf: DEMO_AT,
    since: DEMO_START,
    screenAt: DEMO_AT,
    names: Object.fromEntries(sampleTokens.map((t) => [t.symbol, t.name])),
    sources: null,
  };
}

const emptyRegime: LabRegime = {
  state: null,
  at: null,
  solPrice: null,
  sol3dAvg: null,
  breadthUp: null,
  breadthCount: null,
  breadthPct: null,
  impactCapPct: null,
  killSwitch: null,
};

export function initialLabData(config: LabConfig): LabData {
  if (!config.apiUrl) return sampleData();
  return {
    status: "loading",
    books: [],
    positions: [],
    livePositions: [],
    tokens: [],
    regime: emptyRegime,
    asOf: null,
    since: new Date(0).toISOString(),
    screenAt: null,
    names: {},
    sources: null,
  };
}

/** Keeps the last live data, if any, and marks it as stale. */
export function failedLabData(previous: LabData): LabData {
  if (previous.status === "sample") return previous;
  return { ...previous, status: "error" };
}

/** Fills and token details that do not change between refreshes. */
export type LabCache = {
  fills: Map<string, { status: ApiPosition["status"]; fills: ApiFill[] }>;
  tokens: Map<string, ApiTokenDetail | null>;
};
export const createLabCache = (): LabCache => ({
  fills: new Map(),
  tokens: new Map(),
});

async function eachLimited<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item; item = queue.shift())
        await run(item);
    }),
  );
}

export async function loadLiveData(
  api: LabApi,
  cache: LabCache = createLabCache(),
): Promise<LabData> {
  const [summaries, positions, livePositions, screener, regime, health] = await Promise.all([
    api.books(),
    api.positions(),
    api.positions("auto"),
    api.screener(),
    api.regime(),
    api.health(),
  ]);
  const details = await Promise.all(summaries.map((b) => api.book(b.id)));
  const order = sampleBooks.map((b) => b.id as string);
  const books = details
    .map(mapBook)
    .filter((b): b is Book => b !== null)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  // A position's fills change only when it opens and when it closes.
  await eachLimited(
    [...positions, ...livePositions].filter((p) => cache.fills.get(p.id)?.status !== p.status),
    DETAIL_CONCURRENCY,
    async (p) => {
      const detail = await api.position(p.id);
      cache.fills.set(p.id, { status: p.status, fills: detail.fills });
    },
  );
  const map = (list: typeof positions) =>
    list
      .map((p) => mapPosition(p, cache.fills.get(p.id)!.fills))
      .filter((p): p is Position => p !== null);
  const mapped = map(positions);

  const names: Record<string, string> = {};
  const namesByMint = new Map<string, string>();
  for (const p of [...positions, ...livePositions]) {
    names[p.token.symbol] = p.token.name;
    namesByMint.set(p.token.mint, p.token.name);
  }

  // Token details only add names and authorities, so fetch them for the
  // eligible rows and treat a failed lookup as missing.
  const key = (mint: string, reasons: string[]) => `${mint}|${reasons}`;
  await eachLimited(
    screener.rows.filter(
      (r) => r.passed && !cache.tokens.has(key(r.mint, r.reasons)),
    ),
    DETAIL_CONCURRENCY,
    async (r) => {
      const detail = await api.token(r.mint).catch(() => null);
      cache.tokens.set(key(r.mint, r.reasons), detail);
    },
  );
  const tokens = screener.rows.map((r) =>
    mapScreenRow(
      r,
      cache.tokens.get(key(r.mint, r.reasons)) ?? undefined,
      namesByMint.get(r.mint),
    ),
  );
  for (const t of tokens) names[t.symbol] ??= t.name;

  const asOf = health.server_time;
  const since = mapped.reduce(
    (first, p) => (p.openedAt < first ? p.openedAt : first),
    asOf,
  );
  return {
    status: "live",
    books,
    positions: mapped,
    livePositions: map(livePositions),
    tokens,
    regime: mapRegime(regime.latest, health, details[0]?.risk.impact_cap_pct),
    asOf,
    since,
    screenAt: screener.run_at,
    names,
    sources: mapSources(health),
  };
}

/** How long ago a source last answered: "just now", "9m ago", "2h 51m ago", "3d 4h ago". */
export function sourceAge(at: string, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h ago` : `${days}d ago`;
}

/** WebSocket reconnect delay: 1 s, 2 s, 4 s … capped at 30 s. */
export const backoffDelay = (attempt: number) =>
  Math.min(30_000, 1_000 * 2 ** attempt);

/** Position and regime events mean the REST data is out of date. */
export function refreshesOn(message: unknown) {
  try {
    const event = JSON.parse(String(message)) as { type?: unknown };
    return (
      typeof event.type === "string" &&
      (event.type.startsWith("position.") || event.type === "regime.changed")
    );
  } catch {
    return false;
  }
}

export function connectLabSocket(
  url: string,
  onStale: () => void,
  Socket: typeof WebSocket = WebSocket,
) {
  let socket: WebSocket | undefined;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const open = () => {
    socket = new Socket(url);
    socket.onopen = () => {
      socket?.send(JSON.stringify({ subscribe: ["public"] }));
      // Events may have been missed while disconnected.
      if (attempt > 0) onStale();
      attempt = 0;
    };
    socket.onmessage = (event) => {
      if (refreshesOn(event.data)) onStale();
    };
    socket.onclose = () => {
      if (!closed) retry = setTimeout(open, backoffDelay(attempt++));
    };
  };
  open();
  return () => {
    closed = true;
    clearTimeout(retry);
    socket?.close();
  };
}

export type StatusLine = {
  label: string;
  tone: "pending" | "live" | "offline";
  /** Second line, a UTC date or time, with its ISO instant. */
  detail?: string;
  at?: string;
};

/** "Sample data" | "Live · updated hh:mm UTC" | "Backend unreachable". */
export function statusLine(data: LabData): StatusLine {
  const utc = (at: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(
      new Date(at),
    );
  const clock = (at: string) =>
    utc(at, { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = (at: string) =>
    utc(at, { day: "2-digit", month: "short", year: "numeric" });
  const at = data.asOf ?? undefined;
  switch (data.status) {
    case "sample":
      return {
        label: "Sample data",
        tone: "pending",
        detail: at && `${day(at)} · ${clock(at)} UTC`,
        at,
      };
    case "loading":
      return { label: "Connecting to backend", tone: "offline" };
    case "live":
      return {
        label: `Live · updated ${clock(at!)} UTC`,
        tone: "live",
        detail: day(at!),
        at,
      };
    case "error":
      return {
        label: "Backend unreachable",
        tone: "offline",
        detail: at && `Last update ${day(at)} · ${clock(at)} UTC`,
        at,
      };
  }
}

export function useLabData(config: LabConfig = labConfig()): LabData {
  const { apiUrl, wsUrl } = config;
  const [data, setData] = useState(() => initialLabData({ apiUrl, wsUrl }));
  useEffect(() => {
    if (!apiUrl) return;
    const api = createLabApi(apiUrl);
    const cache = createLabCache();
    let stopped = false;
    let running = false;
    let again = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const next = await loadLiveData(api, cache);
        if (!stopped) setData(next);
      } catch (error) {
        console.warn("Proteus backend request failed", error);
        if (!stopped) setData(failedLabData);
      } finally {
        running = false;
        if (again && !stopped) {
          again = false;
          void refresh();
        }
      }
    };
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    const disconnect = wsUrl
      ? connectLabSocket(wsUrl, () => {
          clearTimeout(debounce);
          debounce = setTimeout(refresh, WS_DEBOUNCE_MS);
        })
      : undefined;
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(debounce);
      disconnect?.();
    };
  }, [apiUrl, wsUrl]);
  return data;
}
