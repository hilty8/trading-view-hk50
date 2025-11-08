# SPEC: IG:HANGSENG を 30 秒足でリアルタイム表示（Collector + WebSocket + Web可視化）

本仕様は CodexCLI に読ませて初期実装を生成するための Markdown 仕様書です。  
取得ライブラリは Mathieu2301/TradingView-API（npm 名称はリポジトリに準拠）。  
描画は tradingview/lightweight-charts。  
対象シンボル: IG:HANGSENG（HK50 相当）。更新間隔: 30 秒。内部時刻は UTC、表示は Asia/Tokyo（JST）。

---

## 0. ゴールと前提

- TradingView の IG:HANGSENG を取得し、30 秒足に集計してブラウザでローソク足表示、リアルタイム更新。
- 取得が 30 秒未満の解像度（ティック/秒足）を提供しない場合は 1 分足へフォールバック。
- 学習・個人利用の試作を想定。利用規約・配信権限・再配布可否は遵守。

---

## 1. ディレクトリ構成（モノレポ）

/ (repo root)
├─ server/                  # Node.js + TypeScript（Collector / Aggregator / WS 配信）
│  ├─ src/
│  │  ├─ tvClient.ts       # TradingView 取得アダプタ
│  │  ├─ aggregator.ts     # 30 秒足（または 1 分足）集計
│  │  ├─ history.ts        # 履歴読み出しと正規化
│  │  ├─ wsServer.ts       # WebSocket 配信（/ws）
│  │  ├─ types.ts          # 共有型（Tick/Bar/WSPayload）
│  │  └─ index.ts          # 起動と配線
│  ├─ .env.example
│  └─ package.json
└─ web/                     # Vite + TypeScript（Lightweight Charts）
   ├─ src/
   │  ├─ main.ts           # WS 接続、チャート初期化、描画更新
   │  ├─ chart.ts          # チャート設定ラッパ（任意）
   │  └─ types.ts          # フロント型
   ├─ index.html
   └─ package.json

---

## 2. 主要技術と依存

- 共通: Node.js 18+
- server: typescript, ts-node, ws, dayjs（utc/timezone プラグイン）, @types/ws, TradingView 取得ライブラリ（@mathieuc/tradingview など実体に合わせて）
- web: lightweight-charts（v5 系）, vite, typescript

---

## 3. 環境変数（server/.env）

TV_USERNAME=             # 必要に応じて
TV_PASSWORD=             # 必要に応じて
TV_AUTH_TOKEN=           # 必要に応じて（Cookie/セッション）
SYMBOL=IG:HANGSENG
RESOLUTION=30s           # "30s" / "1m"（フォールバック）
HISTORY_LOOKBACK=2000    # 初期ロード本数（バー換算）
SERVER_PORT=8080
TZ_DISPLAY=Asia/Tokyo

---

## 4. 型定義（server/src/types.ts）

- Tick
  - ts: number（epoch 秒, UTC）
  - price: number
  - volume?: number

- Bar
  - t: number（バー開始 epoch 秒, UTC）
  - o, h, l, c: number
  - v: number
  - partial?: boolean（確定前なら true）

- WSPayload
  - snapshot: { series, resolution, bars: Bar[] }
  - update: { series, bar: Bar }
  - heartbeat: { ts }
  - error: { message, code? }

- Resolution: "30s" | "1m"

---

## 5. 集計アルゴリズム（server/src/aggregator.ts）

- 内部は UTC。境界は 30 秒なら ...:00 / ...:30、1 分なら ...:00。
- バケット計算: bucket = floor(ts / stepSec) * stepSec（stepSec は 30 または 60）。
- open は最初の価格、high/low は区間の最大/最小、close は最後、volume は合算。
- 別バケットの tick を受信した時点で直前バーを確定（partial=false）。
- 欠損バケットは MVP では生成しない（オプションでダミーバー生成を後続対応）。
- 取得解像度が 30 秒未満を満たさない場合は stepSec=60 に切替え、resolution="1m" を配信。

公開 API:
- constructor(stepSec: number)
- onTick(tick: Tick): Bar | undefined（確定した時のみ Bar を返す）
- finalizeIfDue(nowTs: number): Bar | undefined（任意のタイムベース確定）

---

## 6. 取得クライアント（server/src/tvClient.ts）

要件:
- IG:HANGSENG を購読し tick 相当イベントをコールバックで受信。
- 履歴 API で直近 HISTORY_LOOKBACK 本（可能な最短解像度）を取得し、Tick[] または Bar[] を返す。
- 認証やセッションの扱いは .env に依拠。ライブラリの実 API 名は本アダプタで吸収。

公開 API:
- constructor({ username?, password?, authToken? } = {})
- fetchHistory(symbol: string, lookback: number, resolutionHint: "tick" | "1m"): Promise<Tick[] | Bar[]>
- subscribeTicks(symbol: string, onTick: (t: Tick) => void): () => void（unsubscribe を返す）

---

## 7. 履歴正規化（server/src/history.ts）

- normalizeHistoryToBars(history: Tick[] | Bar[], stepSec: 30 | 60): Bar[]
- history が Tick[] の場合は集計して Bar[] に、すでに Bar[] の場合は境界を丸めて揃える。
- 返却する Bar[] は partial=false で確定済み。

---

## 8. WebSocket 配信（server/src/wsServer.ts）

- エンドポイント: ws://host:port/ws
- 接続時フロー:
  1) 直近 N 本（例: 600）の snapshot を送信
  2) 以降、確定バーごとの update を 1 本送信
  3) 30 秒ごとに heartbeat を送信
- 接続管理は Set<WebSocket>。MVP の接続上限は 100。

公開 API:
- startWSServer(port: number): { broadcast(msg: WSPayload): void }

---

## 9. エントリ（server/src/index.ts）

起動手順:
1) .env 読み込み、SYMBOL, RESOLUTION, HISTORY_LOOKBACK, SERVER_PORT を取得。
2) TradingView クライアント初期化、最小解像度の可用性を確認し stepSec=30 または 60 を決定。
3) 履歴取得 → normalizeHistoryToBars → snapshot 送信。
4) subscribeTicks で onTick: aggregator.onTick → 戻り値が Bar のとき update を broadcast。
5) setInterval で heartbeat。断線は指数バックオフで再接続。
6) 主要イベントとエラーをログ出力。

---

## 10. フロント（web/src/main.ts, chart.ts）

- createChart(container, { timeScale: { timeVisible: true, secondsVisible: true } })
- series = chart.addCandlestickSeries()
- WebSocket 接続:
  - snapshot 受信: series.setData(bars)
  - update 受信: series.update(bar)
- UI:
  - 十字線、ツールチップ、ダーク/ライト切替
  - 最新追従（ユーザがスクロール中は追従停止、末尾に戻ると追従再開）
- 時刻表示は JST（受信データ t は UTC なので、描画時に変換または軽量表示設定で対応）

---

## 11. スクリプトと起動

server/package.json（例）
{
  "name": "tv-ig-hangseng-server",
  "type": "module",
  "scripts": {
    "dev": "ts-node --transpile-only src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "ws": "^8.18.0",
    "dayjs": "^1.11.13"
  },
  "devDependencies": {
    "@types/ws": "^8.5.10",
    "typescript": "^5.6.0",
    "ts-node": "^10.9.2"
  }
}

web（Vite + TS）:
- npm create vite@latest web -- --template vanilla-ts
- cd web && npm i lightweight-charts
- npm run dev

---

## 12. エラーハンドリング / 再接続

- 取得 WS 切断 → 1/2/5/10/30 秒の指数バックオフで再接続。
- 不正値（NaN、逆順時刻）はドロップして warn ログ。
- 配信 WS は 60 秒無通信で切断、heartbeat 実装。
- 認証/権限不足など致命エラーは error メッセージを 1 回送って UI に通知。

---

## 13. テスト観点

- 境界: ...:00 / ...:30 または 1 分境界を跨ぐ tick シナリオで OHLC が正しい。
- 欠損: 30 秒間 tick 無し → バー非生成のギャップが想定通り。
- フォールバック: 30 秒未満不可 → 1 分足に切替、resolution="1m" の配信。
- 再接続: 切断→復旧で重複/欠損なし。
- 負荷: 高頻度 tick でも 30 秒 1 本に集約され CPU/メモリが安定。
- 時刻: 内部 UTC、表示 JST の整合性（ツールチップ等）。

---

## 14. 受け入れ基準

- ブラウザで最新 600 本程度のローソク足が表示される。
- 30 秒ごとに新しい確定バーが追記される（フォールバック時は 1 分）。
- 断線後の自動復旧で表示の重複や欠損がない。
- UI の十字線・ツールチップ・JST 表示が機能。
- ログに接続/切断/再接続/エラー/確定バーが記録される。

---

## 15. セキュリティ / 配布

- 認証情報は .env で管理し配布しない。
- 公開環境では TLS（wss://）推奨。
- 非公式アクセスの規約順守は必須。商用・再配信は行わない。

---

## 16. 今後の拡張

- 進行中バー（partial: true）のリアルタイム更新配信。
- 永続化（SQLite/Redis/KV）で高速復元。
- マルチシンボル対応、解像度切替（30s/1m/5m）。
- テクニカル指標オーバーレイ（SMA/EMA等）。
- Prometheus メトリクス（ws_clients、tick_rate、bar_build_ms）。
