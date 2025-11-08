import "dotenv/config";
import dayjs from "dayjs";
import utcPlugin from "dayjs/plugin/utc.js";
import timezonePlugin from "dayjs/plugin/timezone.js";
import { Aggregator } from "./aggregator.js";
import { normalizeHistoryToBars } from "./history.js";
import { startWSServer } from "./wsServer.js";
import { TVClient } from "./tvClient.js";
import type { Bar, Resolution } from "./types.js";

dayjs.extend(utcPlugin);
dayjs.extend(timezonePlugin);

const SNAPSHOT_WINDOW = 600;

async function main() {
  const {
    SYMBOL = "IG:HANGSENG",
    RESOLUTION = "30s",
    HISTORY_LOOKBACK = "2000",
    SERVER_PORT = "8080",
    TZ_DISPLAY = "Asia/Tokyo",
    TV_USERNAME,
    TV_PASSWORD,
    TV_AUTH_TOKEN,
    MOCK_TV,
  } = process.env;

  const lookback = Number.parseInt(HISTORY_LOOKBACK, 10) || 2000;
  const port = Number.parseInt(SERVER_PORT, 10) || 8080;
  const requestedResolution: Resolution = RESOLUTION === "1m" ? "1m" : "30s";

  const tvClient = new TVClient({
    username: TV_USERNAME,
    password: TV_PASSWORD,
    authToken: TV_AUTH_TOKEN,
    useMock: MOCK_TV === "true",
  });

  let resolution = requestedResolution;
  let stepSec = resolution === "30s" ? 30 : 60;

  let history: Bar[] = [];

  try {
    history = await loadHistory(tvClient, SYMBOL, lookback, stepSec, resolution);
  } catch (err) {
    console.error("Failed to load history:", err);
    history = [];
  }

  if (!history.length && resolution === "30s") {
    console.warn("30s history unavailable. Falling back to 1m resolution.");
    resolution = "1m";
    stepSec = 60;
    try {
      history = await loadHistory(tvClient, SYMBOL, lookback, stepSec, resolution);
    } catch (err) {
      console.error("Fallback history load failed:", err);
      history = [];
    }
  }

  let latestBars = history.slice(-SNAPSHOT_WINDOW);
  const getSnapshot = () => ({ series: SYMBOL, resolution, bars: latestBars });

  const wsServer = startWSServer(port, {
    getSnapshot,
    logger: console,
  });

  console.log(`WS server listening on ws://localhost:${port}/ws`);

  const aggregator = new Aggregator(stepSec);
  const finalizeTimer = setInterval(() => {
    const finalized = aggregator.finalizeIfDue(Math.floor(Date.now() / 1000));
    if (finalized) {
      handleFinalizedBar(finalized);
    }
  }, 5_000);

  function handleFinalizedBar(bar: Bar) {
    latestBars = [...latestBars, bar].slice(-SNAPSHOT_WINDOW);
    wsServer.updateSnapshot(getSnapshot());
    wsServer.broadcast({ type: "update", payload: { series: SYMBOL, bar } });
    logBar(bar, TZ_DISPLAY);
  }

  wsServer.updateSnapshot(getSnapshot());
  wsServer.broadcast({ type: "snapshot", payload: getSnapshot() });

  const unsubscribe = tvClient.subscribeTicks(SYMBOL, (tick) => {
    const finalized = aggregator.onTick(tick);
    if (finalized) {
      handleFinalizedBar(finalized);
    }
  });

  const shutdown = () => {
    console.log("Shutting down...");
    clearInterval(finalizeTimer);
    unsubscribe?.();
    wsServer.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function loadHistory(
  tvClient: TVClient,
  symbol: string,
  lookback: number,
  stepSec: number,
  resolution: Resolution
): Promise<Bar[]> {
  const resolutionHint = resolution === "30s" ? "tick" : "1m";
  const history = await tvClient.fetchHistory(symbol, lookback, resolutionHint);
  return normalizeHistoryToBars(history, stepSec);
}

function logBar(bar: Bar, timezone: string) {
  const time = dayjs.unix(bar.t).tz(timezone).format("YYYY-MM-DD HH:mm:ss");
  console.log(
    `[BAR] ${time} o:${bar.o.toFixed(2)} h:${bar.h.toFixed(2)} l:${bar.l.toFixed(2)} c:${bar.c.toFixed(2)} v:${bar.v.toFixed(2)}`
  );
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
