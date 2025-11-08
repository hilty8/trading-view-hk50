import {
  CandlestickData,
  ColorType,
  CrosshairMode,
  IChartApi,
  ISeriesApi,
  Time,
  UTCTimestamp,
  createChart,
} from "lightweight-charts";
import type { Bar } from "./types";

export type ChartTheme = "light" | "dark";

export interface ChartController {
  setData: (bars: Bar[]) => void;
  update: (bar: Bar) => void;
  setTheme: (theme: ChartTheme) => void;
  api: IChartApi;
}

export function initChart(container: HTMLElement, timezone: string, initialTheme: ChartTheme = "dark"): ChartController {
  const chart = createChart(container, buildChartOptions(container, timezone, initialTheme));
  const series = chart.addCandlestickSeries({
    upColor: "#26a69a",
    borderUpColor: "#26a69a",
    wickUpColor: "#26a69a",
    downColor: "#ef5350",
    borderDownColor: "#ef5350",
    wickDownColor: "#ef5350",
  });

  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) {
      return;
    }
    const { width, height } = entry.contentRect;
    chart.applyOptions({ width, height });
  });
  resizeObserver.observe(container);

  const controller: ChartController = {
    setData(bars) {
      series.setData(mapBars(bars));
    },
    update(bar) {
      series.update(mapBar(bar));
    },
    setTheme(theme) {
      chart.applyOptions(buildChartOptions(container, timezone, theme));
    },
    api: chart,
  };

  return controller;
}

function mapBars(bars: Bar[]): CandlestickData[] {
  return bars.map((bar) => mapBar(bar));
}

function mapBar(bar: Bar): CandlestickData {
  return {
    time: bar.t as UTCTimestamp,
    open: bar.o,
    high: bar.h,
    low: bar.l,
    close: bar.c,
  } satisfies CandlestickData;
}

function buildChartOptions(container: HTMLElement, timezone: string, theme: ChartTheme) {
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 500;
  const background = theme === "dark" ? "#121212" : "#ffffff";
  const textColor = theme === "dark" ? "#e0e0e0" : "#1f1f1f";
  const timeFormatter = buildTimeFormatter(timezone);

  return {
    width,
    height,
    layout: {
      background: {
        type: ColorType.Solid,
        color: background,
      },
      textColor,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: true,
      borderVisible: false,
    },
    localization: {
      timeFormatter,
    },
  } satisfies Parameters<typeof createChart>[1];
}

function buildTimeFormatter(timezone: string) {
  const formatter = new Intl.DateTimeFormat("ja-JP", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: timezone,
  });

  return (time: Time) => {
    if (typeof time === "string") {
      return time;
    }

    const date = new Date(Number(time) * 1000);
    return formatter.format(date);
  };
}
