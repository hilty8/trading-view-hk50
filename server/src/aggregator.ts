import { Bar, Tick } from "./types.js";

export class Aggregator {
  private readonly stepSec: number;
  private currentBucket?: number;
  private workingBar?: Bar;

  constructor(stepSec: number) {
    if (stepSec <= 0) {
      throw new Error("stepSec must be positive");
    }

    this.stepSec = stepSec;
  }

  onTick(tick: Tick): Bar | undefined {
    if (!Number.isFinite(tick.ts) || !Number.isFinite(tick.price)) {
      return undefined;
    }

    const bucket = this.toBucketStart(tick.ts);

    if (this.currentBucket === undefined) {
      this.startBucket(bucket, tick);
      return undefined;
    }

    if (bucket < this.currentBucket) {
      // Out-of-order tick; ignore for MVP.
      return undefined;
    }

    if (bucket > this.currentBucket) {
      const finalized = this.finalizeCurrent();
      this.startBucket(bucket, tick);
      return finalized;
    }

    this.updateWorkingBar(tick);
    return undefined;
  }

  finalizeIfDue(nowTs: number): Bar | undefined {
    if (this.currentBucket === undefined || this.workingBar === undefined) {
      return undefined;
    }

    if (nowTs < this.currentBucket + this.stepSec) {
      return undefined;
    }

    return this.finalizeCurrent();
  }

  private toBucketStart(ts: number): number {
    return Math.floor(ts / this.stepSec) * this.stepSec;
  }

  private startBucket(bucket: number, tick: Tick): void {
    this.currentBucket = bucket;
    this.workingBar = {
      t: bucket,
      o: tick.price,
      h: tick.price,
      l: tick.price,
      c: tick.price,
      v: tick.volume ?? 0,
      partial: true,
    };
  }

  private updateWorkingBar(tick: Tick): void {
    if (!this.workingBar) {
      this.startBucket(this.toBucketStart(tick.ts), tick);
      return;
    }

    this.workingBar.c = tick.price;
    this.workingBar.h = Math.max(this.workingBar.h, tick.price);
    this.workingBar.l = Math.min(this.workingBar.l, tick.price);
    this.workingBar.v += tick.volume ?? 0;
  }

  private finalizeCurrent(): Bar | undefined {
    if (!this.workingBar) {
      return undefined;
    }

    const finalized: Bar = { ...this.workingBar, partial: false };
    this.currentBucket = undefined;
    this.workingBar = undefined;
    return finalized;
  }
}
