import type { Bar, Tick } from "./types.js";

export interface TVClientOptions {
  username?: string;
  password?: string;
  authToken?: string;
  useMock?: boolean;
}

interface TradingViewModule {
  TradingView?: any;
}

export class TVClient {
  private readonly options: TVClientOptions;
  private tvModulePromise?: Promise<TradingViewModule | null>;
  private mockPrice = 18_000;

  constructor(options: TVClientOptions = {}) {
    this.options = options;
  }

  async fetchHistory(
    symbol: string,
    lookback: number,
    resolutionHint: "tick" | "1m"
  ): Promise<Tick[] | Bar[]> {
    const real = await this.fetchHistoryFromTradingView(symbol, lookback, resolutionHint);
    if (real) {
      return real;
    }

    return this.generateMockBars(lookback, resolutionHint === "tick" ? 30 : 60);
  }

  subscribeTicks(symbol: string, onTick: (tick: Tick) => void): () => void {
    const stopReal = this.subscribeViaTradingView(symbol, onTick);
    if (stopReal) {
      return stopReal;
    }

    let active = true;
    const timer = setInterval(() => {
      if (!active) {
        return;
      }

      const tick = this.generateMockTick();
      onTick(tick);
    }, 2_000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }

  private async fetchHistoryFromTradingView(
    symbol: string,
    lookback: number,
    resolutionHint: "tick" | "1m"
  ): Promise<Bar[] | Tick[] | null> {
    if (this.options.useMock) {
      return null;
    }

    const module = await this.loadTradingViewModule();
    if (!module || !module.TradingView) {
      return null;
    }

    // TODO: Integrate actual TradingView API. Placeholder to unblock rest of the stack.
    console.warn("TradingView integration not implemented yet. Falling back to mock data.");
    return null;
  }

  private subscribeViaTradingView(symbol: string, onTick: (tick: Tick) => void): (() => void) | null {
    if (this.options.useMock) {
      return null;
    }

    // TODO: Integrate actual TradingView streaming subscription. Placeholder for future work.
    void symbol;
    void onTick;
    return null;
  }

  private async loadTradingViewModule(): Promise<TradingViewModule | null> {
    if (this.tvModulePromise) {
      return this.tvModulePromise;
    }

    this.tvModulePromise = import("@mathieuc/tradingview").catch((err) => {
      console.warn(`Failed to load TradingView module: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    });

    return this.tvModulePromise;
  }

  private generateMockBars(length: number, stepSec: number): Bar[] {
    const now = Math.floor(Date.now() / 1000);
    const bars: Bar[] = [];
    let price = this.mockPrice;

    for (let i = length - 1; i >= 0; i -= 1) {
      const t = Math.floor((now - i * stepSec) / stepSec) * stepSec;
      const o = price;
      price = this.drunkWalk(price);
      const c = price;
      const h = Math.max(o, c) + Math.random() * 5;
      const l = Math.min(o, c) - Math.random() * 5;
      const v = 1 + Math.random() * 5;
      bars.push({ t, o, h, l, c, v, partial: false });
    }

    this.mockPrice = price;
    return bars;
  }

  private generateMockTick(): Tick {
    const ts = Math.floor(Date.now() / 1000);
    this.mockPrice = this.drunkWalk(this.mockPrice);
    return {
      ts,
      price: this.mockPrice,
      volume: Math.random() * 5,
    };
  }

  private drunkWalk(base: number): number {
    const variation = (Math.random() - 0.5) * 10;
    return Math.max(1, base + variation);
  }
}
