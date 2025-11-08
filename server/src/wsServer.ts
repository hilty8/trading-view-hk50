import { WebSocketServer, WebSocket } from "ws";
import type { SnapshotPayload, WSPayload } from "./types.js";

interface WSServerOptions {
  path?: string;
  maxClients?: number;
  heartbeatIntervalMs?: number;
  getSnapshot?: () => SnapshotPayload | null;
  logger?: Pick<typeof console, "info" | "warn" | "error">;
}

export interface WSBroadcastServer {
  broadcast: (payload: WSPayload) => void;
  updateSnapshot: (snapshot: SnapshotPayload) => void;
  stop: () => void;
}

export function startWSServer(port: number, options: WSServerOptions = {}): WSBroadcastServer {
  const {
    path = "/ws",
    maxClients = 100,
    heartbeatIntervalMs = 30_000,
    getSnapshot,
    logger = console,
  } = options;

  const wss = new WebSocketServer({ port, path });
  const clients = new Set<WebSocket>();
  let latestSnapshot: SnapshotPayload | null = getSnapshot ? getSnapshot() : null;
  let isShuttingDown = false;

  const heartbeatTimer = setInterval(() => {
    broadcast({ type: "heartbeat", payload: { ts: Math.floor(Date.now() / 1000) } });
  }, heartbeatIntervalMs);

  wss.on("connection", (socket) => {
    if (clients.size >= maxClients) {
      socket.close(1013, "server_busy");
      return;
    }

    clients.add(socket);

    socket.on("close", () => {
      clients.delete(socket);
    });

    socket.on("error", (err) => {
      logger.warn?.(`WS client error: ${err instanceof Error ? err.message : String(err)}`);
    });

    if (latestSnapshot) {
      safeSend(socket, { type: "snapshot", payload: latestSnapshot });
    }
  });

  wss.on("error", (err) => {
    logger.error?.(`WS server error: ${err instanceof Error ? err.message : String(err)}`);
  });

  function safeSend(socket: WebSocket, payload: WSPayload) {
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }

    try {
      socket.send(JSON.stringify(payload));
    } catch (err) {
      logger.warn?.(`Failed to send payload: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function broadcast(payload: WSPayload) {
    const serialized = JSON.stringify(payload);
    for (const socket of [...clients]) {
      if (socket.readyState !== WebSocket.OPEN) {
        clients.delete(socket);
        continue;
      }

      try {
        socket.send(serialized);
      } catch (err) {
        clients.delete(socket);
        logger.warn?.(`Failed to broadcast payload: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  function updateSnapshot(snapshot: SnapshotPayload) {
    latestSnapshot = snapshot;
  }

  function stop() {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    clearInterval(heartbeatTimer);
    wss.close();
    for (const socket of clients) {
      try {
        socket.close(1001, "server_shutdown");
      } catch (err) {
        logger.warn?.(`Failed to close socket: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    clients.clear();
  }

  return { broadcast, updateSnapshot, stop };
}
