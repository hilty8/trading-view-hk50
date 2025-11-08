export type Resolution = "30s" | "1m";

export interface Tick {
  ts: number; // epoch seconds UTC
  price: number;
  volume?: number;
}

export interface Bar {
  t: number; // bucket start epoch seconds UTC
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  partial?: boolean;
}

export type SnapshotPayload = {
  series: string;
  resolution: Resolution;
  bars: Bar[];
};

export type UpdatePayload = {
  series: string;
  bar: Bar;
};

export type HeartbeatPayload = {
  ts: number;
};

export type ErrorPayload = {
  message: string;
  code?: string;
};

export type WSPayload =
  | { type: "snapshot"; payload: SnapshotPayload }
  | { type: "update"; payload: UpdatePayload }
  | { type: "heartbeat"; payload: HeartbeatPayload }
  | { type: "error"; payload: ErrorPayload };
