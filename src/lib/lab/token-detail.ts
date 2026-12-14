"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { TokenDetail as ApiTokenDetail } from "@lab-contract/api";
import { createLabApi } from "./api";
import { labConfig } from "./source";

/**
 * Each token's detail (GET /api/tokens/:mint): its pools, its authorities and
 * its daily candles. Fetched when a panel asks for it and kept for the
 * session, one request per token. A failed lookup is kept as null until the
 * page reloads.
 */
const resolved = new Map<string, ApiTokenDetail | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();

/** Sample tokens are fictional; the backend has nothing on them. */
export const isSampleMint = (mint: string) => mint.startsWith("sample-");

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function load(mint: string) {
  if (resolved.has(mint) || pending.has(mint)) return;
  const { apiUrl } = labConfig();
  if (!apiUrl || isSampleMint(mint)) {
    resolved.set(mint, null);
    notify();
    return;
  }
  pending.add(mint);
  createLabApi(apiUrl)
    .token(mint)
    .catch(() => null)
    .then((detail) => {
      pending.delete(mint);
      resolved.set(mint, detail);
      notify();
    });
}

/** The token's detail: undefined while it loads, null when there is none. */
export function useTokenDetail(mint: string | null): ApiTokenDetail | null | undefined {
  const sample = mint !== null && isSampleMint(mint);
  const detail = useSyncExternalStore(
    subscribe,
    () => (mint === null || sample ? null : resolved.get(mint)),
    () => (sample ? null : undefined),
  );
  useEffect(() => {
    if (mint) load(mint);
  }, [mint]);
  return detail;
}
