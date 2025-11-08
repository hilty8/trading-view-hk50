import { Aggregator } from "./aggregator.js";
import { Bar, Tick } from "./types.js";

const isTickArray = (items: Tick[] | Bar[]): items is Tick[] => {
  if (!items.length) {
    return false;
  }

  return Object.hasOwn(items[0], "price");
};

export function normalizeHistoryToBars(history: Tick[] | Bar[], stepSec: number): Bar[] {
  if (!history.length) {
    return [];
  }

  if (isTickArray(history)) {
    const sorted = [...history].sort((a, b) => a.ts - b.ts);
    const aggregator = new Aggregator(stepSec);
    const bars: Bar[] = [];

    for (const tick of sorted) {
      const finalized = aggregator.onTick(tick);
      if (finalized) {
        bars.push(finalized);
      }
    }

    const tailFinalize = aggregator.finalizeIfDue(sorted[sorted.length - 1].ts + stepSec);
    if (tailFinalize) {
      bars.push(tailFinalize);
    }

    return bars;
  }

  const normalized = history
    .map((bar) => {
      const bucket = Math.floor(bar.t / stepSec) * stepSec;
      return {
        t: bucket,
        o: bar.o,
        h: bar.h,
        l: bar.l,
        c: bar.c,
        v: bar.v ?? 0,
        partial: false,
      } satisfies Bar;
    })
    .sort((a, b) => a.t - b.t);

  return normalized;
}
