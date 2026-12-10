import websocket, { type WebSocket } from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Health, WsEvent } from '../contract/api.js';
import { readHealth, type ReadDeps } from './readers.js';

const publicSubscribers = new Set<WebSocket>();
const subscribe = z.object({ subscribe: z.array(z.enum(['public', 'wallet'])), token: z.string().optional() });
const pingIntervalMs = 25_000;
const healthPollMs = 1_000;

function send(socket: WebSocket, message: string) {
  if (socket.readyState !== socket.OPEN) return;
  if (socket.bufferedAmount > 256 * 1024) {
    socket.terminate();
    return;
  }
  socket.send(message);
}

function sendEvent(sockets: ReadonlySet<WebSocket>, event: WsEvent) {
  if (!sockets.size) return;
  const message = JSON.stringify(event);
  for (const socket of sockets) send(socket, message);
}

export function broadcast(event: WsEvent): void {
  switch (event.type) {
    case 'signal.created':
    case 'signal.updated':
      return;
    case 'position.opened':
    case 'position.updated':
    case 'position.closed':
      if (event.data.mode !== 'paper') return;
      break;
  }
  sendEvent(publicSubscribers, event);
}

function healthChanged(before: Health, after: Health): boolean {
  return before.status !== after.status || before.sources.coingecko.stale !== after.sources.coingecko.stale
    || before.sources.jupiter.stale !== after.sources.jupiter.stale || before.sources.rpc.stale !== after.sources.rpc.stale;
}

async function registerSocketRoute(app: FastifyInstance, deps: ReadDeps) {
  const subscribers = new Set<WebSocket>();
  let lastHealth: Health | undefined;
  let sampling: Promise<void> | undefined;

  function pollHealth() {
    if (!subscribers.size || sampling) return;
    sampling = readHealth(deps).then((health) => {
      if (lastHealth && healthChanged(lastHealth, health)) {
        sendEvent(subscribers, { type: 'health.changed', at: health.server_time, data: health });
      }
      lastHealth = health;
    }).catch(() => {
      app.log.warn('WebSocket health check failed');
    }).finally(() => { sampling = undefined; });
  }

  const healthTimer = setInterval(pollHealth, healthPollMs);
  healthTimer.unref();
  app.addHook('onClose', async () => {
    clearInterval(healthTimer);
    await sampling;
  });

  app.get('/ws', { websocket: true }, (socket) => {
    const pingTimer = setInterval(() => send(socket, '{"type":"ping"}'), pingIntervalMs);
    pingTimer.unref();

    socket.on('message', (data) => {
      let message: unknown;
      try {
        message = JSON.parse(data.toString());
      } catch {
        socket.close(1003);
        return;
      }
      const result = subscribe.safeParse(message);
      if (!result.success || !result.data.subscribe.includes('public')) return;
      subscribers.add(socket);
      publicSubscribers.add(socket);
      pollHealth();
    });
    socket.on('error', () => socket.terminate());
    socket.once('close', () => {
      clearInterval(pingTimer);
      publicSubscribers.delete(socket);
      subscribers.delete(socket);
    });
  });
}

export function registerWebSocket(app: FastifyInstance, deps: ReadDeps) {
  app.register(websocket, { options: { maxPayload: 4 * 1024 } });
  app.register(registerSocketRoute, deps);
}
