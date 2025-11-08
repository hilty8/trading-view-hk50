import type { WSPayload, SnapshotPayload, UpdatePayload, HeartbeatPayload } from "./types";
import { ChartTheme, initChart } from "./chart";

const displayTz = import.meta.env.VITE_DISPLAY_TZ ?? "Asia/Tokyo";
const wsUrl = import.meta.env.VITE_WS_URL ?? deriveWSURL();

injectStyles();

const app = document.getElementById("app");
if (!app) {
  throw new Error("Missing #app root");
}

app.innerHTML = `
  <div class="layout">
    <header class="toolbar">
      <div class="info">
        <span id="series-label" class="series">IG:HANGSENG</span>
        <span id="resolution-label" class="resolution">30s</span>
        <span id="status-label" class="status">接続中...</span>
        <span id="heartbeat-label" class="heartbeat"></span>
      </div>
      <div class="actions">
        <button id="follow-button" disabled>最新へ</button>
        <button id="theme-toggle">ライトテーマ</button>
      </div>
    </header>
    <div class="chart-wrapper">
      <div id="chart-root"></div>
    </div>
  </div>
`;

const chartRoot = document.getElementById("chart-root");
if (!chartRoot) {
  throw new Error("Missing chart container");
}

const chart = initChart(chartRoot, displayTz, "dark");
const timeScale = chart.api.timeScale();

const seriesLabel = document.getElementById("series-label") as HTMLSpanElement;
const resolutionLabel = document.getElementById("resolution-label") as HTMLSpanElement;
const statusLabel = document.getElementById("status-label") as HTMLSpanElement;
const heartbeatLabel = document.getElementById("heartbeat-label") as HTMLSpanElement;
const followButton = document.getElementById("follow-button") as HTMLButtonElement;
const themeButton = document.getElementById("theme-toggle") as HTMLButtonElement;

let currentTheme: ChartTheme = "dark";
let followLatest = true;
let lastLogicalIndex = 0;

followButton.addEventListener("click", () => {
  followLatest = true;
  followButton.disabled = true;
  timeScale.scrollToRealTime();
});

themeButton.addEventListener("click", () => {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  chart.setTheme(currentTheme);
  themeButton.textContent = currentTheme === "dark" ? "ライトテーマ" : "ダークテーマ";
});

timeScale.subscribeVisibleLogicalRangeChange((range) => {
  if (!range || lastLogicalIndex <= 0 || range.to === undefined) {
    return;
  }

  const shouldFollow = range.to >= lastLogicalIndex - 1;
  followLatest = shouldFollow;
  followButton.disabled = shouldFollow;
});

let ws: WebSocket | null = null;
let reconnectAttempts = 0;
let reconnectTimer: number | null = null;
const retrySchedule = [1_000, 2_000, 5_000, 10_000, 30_000];

connect();

function connect() {
  clearReconnectTimer();
  ws = new WebSocket(wsUrl);
  statusLabel.textContent = "接続中...";

  ws.onopen = () => {
    reconnectAttempts = 0;
    statusLabel.textContent = "接続済";
  };

  ws.onmessage = (event) => {
    const payload: WSPayload = JSON.parse(event.data);
    handlePayload(payload);
  };

  ws.onerror = () => {
    statusLabel.textContent = "エラー - 再接続待ち";
  };

  ws.onclose = () => {
    statusLabel.textContent = "切断 - 再接続中";
    scheduleReconnect();
  };
}

function handlePayload(message: WSPayload) {
  switch (message.type) {
    case "snapshot":
      applySnapshot(message.payload);
      break;
    case "update":
      applyUpdate(message.payload);
      break;
    case "heartbeat":
      applyHeartbeat(message.payload);
      break;
    case "error":
      statusLabel.textContent = `エラー: ${message.payload.message}`;
      break;
    default:
      break;
  }
}

function applySnapshot(payload: SnapshotPayload) {
  seriesLabel.textContent = payload.series;
  resolutionLabel.textContent = payload.resolution;
  chart.setData(payload.bars);
  lastLogicalIndex = Math.max(0, payload.bars.length - 1);
  followLatest = true;
  followButton.disabled = true;
  timeScale.scrollToRealTime();
}

function applyUpdate(payload: UpdatePayload) {
  chart.update(payload.bar);
  lastLogicalIndex += 1;
  if (followLatest) {
    timeScale.scrollToRealTime();
  } else {
    followButton.disabled = false;
  }
}

const heartbeatFormatter = new Intl.DateTimeFormat("ja-JP", {
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: displayTz,
});

function applyHeartbeat(payload: HeartbeatPayload) {
  heartbeatLabel.textContent = `HB ${heartbeatFormatter.format(payload.ts * 1000)}`;
}

function scheduleReconnect() {
  reconnectAttempts += 1;
  const delay = retrySchedule[Math.min(reconnectAttempts - 1, retrySchedule.length - 1)];
  reconnectTimer = window.setTimeout(() => {
    connect();
  }, delay);
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function injectStyles() {
  const style = document.createElement("style");
  style.textContent = `
    :root {
      font-family: "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #f5f5f5;
      background: #0f1115;
    }
    body {
      margin: 0;
      min-height: 100vh;
      background: #0f1115;
    }
    .layout {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    .toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.75rem 1rem;
      background: rgba(15, 17, 21, 0.95);
      position: sticky;
      top: 0;
      z-index: 10;
      gap: 1rem;
    }
    .toolbar .info {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
      align-items: baseline;
    }
    .toolbar .actions {
      display: flex;
      gap: 0.5rem;
    }
    .toolbar button {
      background: #1f4ed8;
      color: #fff;
      border: none;
      border-radius: 4px;
      padding: 0.35rem 0.75rem;
      cursor: pointer;
      font-size: 0.85rem;
    }
    .toolbar button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .chart-wrapper {
      flex: 1;
      display: flex;
      min-height: 0;
    }
    #chart-root {
      flex: 1;
      min-height: 0;
    }
  `;
  document.head.appendChild(style);
}

function deriveWSURL() {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.host}/ws`;
}
