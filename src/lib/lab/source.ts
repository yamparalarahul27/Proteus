"use client";

import { useEffect, useState } from "react";
import { proofSchema, wsEventSchema } from "@lab-contract/schemas";
import sampleProof from "@lab-contract/fixtures/proof.json";
import {
  createLabApi,
  mapProof,
  type LabBook,
  type LabPosition,
  type LabProof,
  type LabRegime,
  type LabToken,
} from "./api";
import { books, DEMO_AT, positions, tokens } from "./mock-data";

const apiUrl = process.env.NEXT_PUBLIC_LAB_API_URL?.trim();
const wsUrl = process.env.NEXT_PUBLIC_LAB_WS_URL?.trim();
const refreshMs = 30_000;

export type LabData = {
  status: "sample" | "loading" | "live" | "error";
  books: LabBook[];
  positions: LabPosition[];
  tokens: LabToken[];
  regime: LabRegime | null;
  proofs: LabProof[];
  asOf: string | null;
  screenAt: string | null;
  killSwitch: boolean | null;
};

export function initialLabData(apiUrl: string | undefined): LabData {
  if (apiUrl) {
    return {
      status: "loading",
      books: [],
      positions: [],
      tokens: [],
      regime: null,
      proofs: [],
      asOf: null,
      screenAt: null,
      killSwitch: null,
    };
  }
  return {
    status: "sample",
    books,
    positions,
    tokens,
    regime: {
      state: "RISK_ON",
      solPrice: 238.4,
      solAverage: 231.2,
      breadthPct: 75,
      breadthCount: 4,
    },
    proofs: [mapProof(proofSchema.parse(sampleProof))],
    asOf: DEMO_AT,
    screenAt: DEMO_AT,
    killSwitch: false,
  };
}

function shouldRefresh(message: string) {
  let payload: unknown;
  try {
    payload = JSON.parse(message);
  } catch {
    return false;
  }
  const event = wsEventSchema.safeParse(payload);
  if (!event.success) return false;
  const { type } = event.data;
  return (
    type.startsWith("position.") ||
    type === "regime.changed" ||
    type === "proof.posted"
  );
}

export function subscribeLabData(
  apiUrl: string | undefined,
  wsUrl: string | undefined,
  publish: (data: LabData) => void,
) {
  if (!apiUrl) return () => {};
  const baseUrl = apiUrl;
  const closedPositions = new Map<string, LabPosition>();
  let lastData = initialLabData(baseUrl);
  let stopped = false;
  let request: AbortController | undefined;
  let queued = false;

  async function refresh() {
    if (stopped) return;
    if (request) {
      queued = true;
      return;
    }
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), refreshMs);
    try {
      const api = createLabApi(baseUrl, {
        signal: controller.signal,
        closedPositions,
      });
      const [books, open, closed, screen, regime, health, proofs] =
        await Promise.all([
          api.books(),
          api.positions("open"),
          api.positions("closed"),
          api.screener(),
          api.regime(),
          api.health(),
          api.proofs(),
        ]);
      // A position can close between the two list reads. The detail is authoritative.
      const positions = [
        ...new Map([...open, ...closed].map((p) => [p.id, p])).values(),
      ];
      lastData = {
        status: "live",
        books,
        positions,
        tokens: screen.tokens,
        regime,
        proofs,
        asOf: health.server_time,
        screenAt: screen.runAt,
        killSwitch: health.kill_switch,
      };
    } catch {
      controller.abort();
      lastData = { ...lastData, status: "error" };
    } finally {
      clearTimeout(timeout);
      request = undefined;
    }
    if (stopped) return;
    publish(lastData);
    if (queued) {
      queued = false;
      void refresh();
    }
  }

  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 1000;
  let hasConnected = false;

  function scheduleReconnect() {
    if (stopped) return;
    retry = setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, refreshMs);
  }

  function connect() {
    if (stopped || !wsUrl) return;
    let connection: WebSocket;
    try {
      connection = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = connection;
    connection.addEventListener("open", () => {
      if (stopped) return;
      connection.send(JSON.stringify({ subscribe: ["public"] }));
      retryMs = 1000;
      if (hasConnected) void refresh();
      hasConnected = true;
    });
    connection.addEventListener("message", ({ data }) => {
      if (typeof data === "string" && shouldRefresh(data)) void refresh();
    });
    connection.addEventListener("close", scheduleReconnect, { once: true });
  }

  void refresh();
  const interval = setInterval(refresh, refreshMs);
  connect();
  return () => {
    stopped = true;
    clearInterval(interval);
    clearTimeout(retry);
    request?.abort();
    socket?.close();
  };
}

export function useLabData() {
  const [data, setData] = useState(() => initialLabData(apiUrl));
  useEffect(() => subscribeLabData(apiUrl, wsUrl, setData), []);
  return data;
}
