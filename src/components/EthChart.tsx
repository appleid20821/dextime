import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import type { Candle, ChartMarker, PlotLine } from '../types/market';
import { formatAssetPrice, getChartPriceFormat } from '../lib/format';

const MAX_RENDER_WINDOW = 25_000;

export interface SyncProgress {
  loaded: number;
  target: number;
  pct: number;
  source: string;
  fromCache: boolean;
}

interface EthChartProps {
  pairLabel: string;
  candles: Candle[];
  latestTick: Candle | null;
  plots: PlotLine[];
  markers: ChartMarker[];
  showVolume: boolean;
  showIndicators: boolean;
  showMarkers: boolean;
  isDark: boolean;
  isLoading: boolean;
  syncProgress: SyncProgress | null;
  error: string | null;
  fitSignal: number;
  focusTime: number | null;
  onRetry: () => void;
}

interface HoverOhlc {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  changePct: number;
}

function formatPrice(v: number): string {
  return formatAssetPrice(v);
}

function formatVol(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(2)}K`;
  return v.toFixed(2);
}

function formatShortDate(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function EthChart({
  pairLabel,
  candles,
  latestTick,
  plots,
  markers,
  showVolume,
  showIndicators,
  showMarkers,
  isDark,
  isLoading,
  syncProgress,
  error,
  fitSignal,
  focusTime,
  onRetry,
}: EthChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram', Time> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const overlaySeriesRef = useRef<ISeriesApi<'Line', Time>[]>([]);
  const candleMapRef = useRef<Map<number, Candle>>(new Map());
  const lastRenderedTimeRef = useRef<number | null>(null);

  const [hoverOhlc, setHoverOhlc] = useState<HoverOhlc | null>(null);
  // Window end index (exclusive) when candles.length > MAX_RENDER_WINDOW
  const [windowEnd, setWindowEnd] = useState<number>(candles.length);

  // Reset window to the latest live edge whenever the dataset changes
  useEffect(() => {
    setWindowEnd(candles.length);
  }, [candles]);

  const isWindowed = candles.length > MAX_RENDER_WINDOW;
  const clampedEnd = Math.min(candles.length, Math.max(Math.min(candles.length, MAX_RENDER_WINDOW), windowEnd));
  const winStart = isWindowed ? Math.max(0, clampedEnd - MAX_RENDER_WINDOW) : 0;
  const winEnd = isWindowed ? clampedEnd : candles.length;
  const isAtLiveEdge = winEnd >= candles.length;

  const visibleCandles = useMemo(() => {
    if (!isWindowed) return candles;
    return candles.slice(winStart, winEnd);
  }, [candles, isWindowed, winStart, winEnd]);

  // Initialize chart instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 460,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0D121D' : '#FFFFFF' },
        textColor: isDark ? '#94A3B8' : '#475569',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
        horzLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
      },
      rightPriceScale: {
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#F43F5E',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#F43F5E',
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });

    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    markersPluginRef.current = markersPlugin;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoverOhlc(null);
        return;
      }
      const c = candleMapRef.current.get(param.time);
      if (c) {
        const changePct = c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0;
        setHoverOhlc({
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
          changePct,
        });
      }
    });

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      markersPlugin.detach();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      markersPluginRef.current = null;
      overlaySeriesRef.current = [];
    };
  }, []);

  // Update theme colors without recreating chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0D121D' : '#FFFFFF' },
        textColor: isDark ? '#94A3B8' : '#475569',
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
      },
      rightPriceScale: { borderColor: isDark ? '#1E2636' : '#E2E8F0' },
      timeScale: { borderColor: isDark ? '#1E2636' : '#E2E8F0' },
    });
  }, [isDark]);

  // Populate active window candles & volume
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !volumeSeries || !chart) return;

    if (visibleCandles.length === 0) {
      lastRenderedTimeRef.current = null;
      candleMapRef.current = new Map();
      candleSeries.setData([]);
      volumeSeries.setData([]);
      return;
    }

    const map = new Map<number, Candle>();
    const candleData: CandlestickData<Time>[] = [];
    const volData: HistogramData<Time>[] = [];
    let prevTime = -Infinity;

    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      if (!Number.isFinite(c.time) || !Number.isFinite(c.close) || c.time <= prevTime) continue;
      prevTime = c.time;
      map.set(c.time, c);
      const t = c.time as UTCTimestamp;
      candleData.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close });
      volData.push({
        time: t,
        value: Number.isFinite(c.volume) ? c.volume : 0,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)',
      });
    }

    if (candleData.length === 0) {
      lastRenderedTimeRef.current = null;
      return;
    }

    const samplePrice = visibleCandles[visibleCandles.length - 1]?.close ?? 100;
    const priceFormat = getChartPriceFormat(samplePrice);
    candleSeries.applyOptions({ priceFormat });

    candleMapRef.current = map;
    lastRenderedTimeRef.current = prevTime;
    candleSeries.setData(candleData);
    volumeSeries.setData(volData);

    if (candleData.length > 150) {
      chart.timeScale().setVisibleLogicalRange({ from: candleData.length - 140, to: candleData.length + 6 });
    } else {
      chart.timeScale().fitContent();
    }
  }, [visibleCandles]);

  // Live tick update (only when viewing the live edge and tick is not older than last rendered candle!)
  useEffect(() => {
    if (isLoading || !isAtLiveEdge || !latestTick || !candleSeriesRef.current || !volumeSeriesRef.current) return;
    if (candleMapRef.current.size === 0 || lastRenderedTimeRef.current === null) return;
    if (
      !Number.isFinite(latestTick.time) ||
      !Number.isFinite(latestTick.open) ||
      !Number.isFinite(latestTick.high) ||
      !Number.isFinite(latestTick.low) ||
      !Number.isFinite(latestTick.close)
    ) {
      return;
    }
    if (latestTick.time < lastRenderedTimeRef.current) return;

    const t = latestTick.time as UTCTimestamp;
    try {
      candleMapRef.current.set(latestTick.time, latestTick);
      candleSeriesRef.current.update({
        time: t,
        open: latestTick.open,
        high: latestTick.high,
        low: latestTick.low,
        close: latestTick.close,
      });
      volumeSeriesRef.current.update({
        time: t,
        value: Number.isFinite(latestTick.volume) ? latestTick.volume : 0,
        color:
          latestTick.close >= latestTick.open
            ? 'rgba(16, 185, 129, 0.28)'
            : 'rgba(244, 63, 94, 0.28)',
      });
      lastRenderedTimeRef.current = latestTick.time;
    } catch {
      // Ignore out-of-order tick race during pair/timeframe transitions
    }
  }, [latestTick, isAtLiveEdge, isLoading]);

  // Toggle volume visibility
  useEffect(() => {
    volumeSeriesRef.current?.applyOptions({ visible: showVolume });
  }, [showVolume]);

  // Update strategy indicator overlay lines strictly for [winStart, winEnd)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    for (const s of overlaySeriesRef.current) {
      try {
        chart.removeSeries(s);
      } catch {
        // already removed
      }
    }
    overlaySeriesRef.current = [];

    if (!showIndicators || candles.length === 0) return;

    const samplePrice = candles[candles.length - 1]?.close ?? 100;
    const priceFormat = getChartPriceFormat(samplePrice);
    const overlayPlots = plots.filter((p) => p.isOverlay && p.values.length === candles.length);
    for (const p of overlayPlots) {
      const line = chart.addSeries(LineSeries, {
        color: p.color,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
        priceFormat,
      });

      const lineData: LineData<Time>[] = [];
      for (let i = winStart; i < winEnd; i++) {
        const v = p.values[i];
        if (v === v && Number.isFinite(v)) {
          lineData.push({ time: candles[i].time as UTCTimestamp, value: v });
        }
      }
      line.setData(lineData);
      overlaySeriesRef.current.push(line);
    }
  }, [plots, showIndicators, candles, winStart, winEnd]);

  // Update Buy/Sell strategy markers strictly within visible window
  useEffect(() => {
    const plugin = markersPluginRef.current;
    if (!plugin) return;

    if (!showMarkers || markers.length === 0 || visibleCandles.length === 0) {
      plugin.setMarkers([]);
      return;
    }

    const minTime = visibleCandles[0].time;
    const maxTime = visibleCandles[visibleCandles.length - 1].time;
    const formatted: SeriesMarker<Time>[] = [];

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (m.time >= minTime && m.time <= maxTime) {
        formatted.push({
          time: m.time as UTCTimestamp,
          position: m.position,
          color: m.color,
          shape: m.shape,
          text: m.text,
        });
      }
    }
    plugin.setMarkers(formatted);
  }, [markers, showMarkers, visibleCandles]);

  // Fit content trigger
  useEffect(() => {
    if (fitSignal > 0 && chartRef.current) {
      chartRef.current.timeScale().fitContent();
    }
  }, [fitSignal]);

  // Focus specific trade timestamp across ALL 300,000 candles (shifts window if needed!)
  useEffect(() => {
    if (!focusTime || candles.length === 0) return;
    const globalIdx = candles.findIndex((c) => c.time >= focusTime);
    if (globalIdx === -1) return;

    if (isWindowed && (globalIdx < winStart || globalIdx >= winEnd)) {
      const targetEnd = Math.min(
        candles.length,
        Math.max(MAX_RENDER_WINDOW, globalIdx + Math.floor(MAX_RENDER_WINDOW / 2))
      );
      setWindowEnd(targetEnd);
      // After window shifts, set logical range on next microtask
      setTimeout(() => {
        const nextStart = Math.max(0, targetEnd - MAX_RENDER_WINDOW);
        const localIdx = globalIdx - nextStart;
        chartRef.current?.timeScale().setVisibleLogicalRange({
          from: Math.max(0, localIdx - 35),
          to: Math.min(MAX_RENDER_WINDOW + 5, localIdx + 45),
        });
      }, 60);
    } else if (chartRef.current) {
      const localIdx = globalIdx - winStart;
      chartRef.current.timeScale().setVisibleLogicalRange({
        from: Math.max(0, localIdx - 35),
        to: Math.min(visibleCandles.length + 5, localIdx + 45),
      });
    }
  }, [focusTime, candles, isWindowed, winStart, winEnd, visibleCandles.length]);

  const activeBar =
    hoverOhlc ??
    (latestTick && isAtLiveEdge
      ? {
          open: latestTick.open,
          high: latestTick.high,
          low: latestTick.low,
          close: latestTick.close,
          volume: latestTick.volume,
          changePct:
            latestTick.open > 0 ? ((latestTick.close - latestTick.open) / latestTick.open) * 100 : 0,
        }
      : visibleCandles.length > 0
      ? (() => {
          const last = visibleCandles[visibleCandles.length - 1];
          return {
            open: last.open,
            high: last.high,
            low: last.low,
            close: last.close,
            volume: last.volume,
            changePct: last.open > 0 ? ((last.close - last.open) / last.open) * 100 : 0,
          };
        })()
      : null);

  const visibleOverlays = showIndicators ? plots.filter((p) => p.isOverlay) : [];

  const shiftWindow = (delta: number) => {
    setWindowEnd((prev) =>
      Math.min(candles.length, Math.max(MAX_RENDER_WINDOW, prev + delta))
    );
  };

  return (
    <div className="relative w-full h-[460px] lg:h-[520px] bg-white dark:bg-[#0D121D] border-b border-slate-200 dark:border-[#1E2636]">
      {/* Live OHLCV + Indicator Overlay Legend */}
      {activeBar && !isLoading && !error && (
        <div
          dir="ltr"
          className="pointer-events-none absolute top-3 left-3 z-10 flex flex-col gap-1 text-xs font-mono-num"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-white/85 dark:bg-[#0D121D]/85 backdrop-blur-xs px-2 py-1 rounded">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{pairLabel}</span>
            <span className="text-slate-500 dark:text-slate-400">
              O <span className="text-slate-800 dark:text-slate-200">{formatPrice(activeBar.open)}</span>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              H <span className="text-emerald-600 dark:text-emerald-400">{formatPrice(activeBar.high)}</span>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              L <span className="text-rose-600 dark:text-rose-400">{formatPrice(activeBar.low)}</span>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              C{' '}
              <span
                className={
                  activeBar.changePct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                {formatPrice(activeBar.close)} ({activeBar.changePct >= 0 ? '+' : ''}
                {activeBar.changePct.toFixed(2)}%)
              </span>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Vol <span className="text-slate-700 dark:text-slate-300">{formatVol(activeBar.volume)}</span>
            </span>
          </div>

          {visibleOverlays.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2 text-[11px]">
              {visibleOverlays.map((p) => {
                const idx = winEnd - 1;
                const val = idx >= 0 && idx < p.values.length ? p.values[idx] : NaN;
                return (
                  <span key={p.title} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span className="inline-block w-2.5 h-0.5" style={{ backgroundColor: p.color }} />
                    <span>{p.title}:</span>
                    <span className="text-slate-900 dark:text-slate-100">
                      {val === val && Number.isFinite(val) ? formatPrice(val) : '—'}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Window Navigator when > 25,000 candles are loaded */}
      {isWindowed && !isLoading && !error && visibleCandles.length > 0 && (
        <div className="absolute bottom-9 left-3 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white/90 dark:bg-[#111622]/90 backdrop-blur-xs text-[11px] text-slate-600 dark:text-slate-300">
          <button
            type="button"
            disabled={winStart === 0}
            onClick={() => shiftWindow(-Math.floor(MAX_RENDER_WINDOW * 0.75))}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-35 transition-colors whitespace-nowrap"
          >
            <ChevronRight className="w-3.5 h-3.5" />
            قدیمی‌تر
          </button>
          <span dir="ltr" className="font-mono-num text-slate-500 dark:text-slate-400 px-1">
            {formatShortDate(visibleCandles[0].time)} → {formatShortDate(visibleCandles[visibleCandles.length - 1].time)}
          </span>
          <button
            type="button"
            disabled={isAtLiveEdge}
            onClick={() => shiftWindow(Math.floor(MAX_RENDER_WINDOW * 0.75))}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-35 transition-colors whitespace-nowrap"
          >
            جدیدتر
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          {!isAtLiveEdge && (
            <button
              type="button"
              onClick={() => setWindowEnd(candles.length)}
              className="mr-1 px-2 py-0.5 rounded bg-blue-600 text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              زنده
            </button>
          )}
        </div>
      )}

      {/* Chart Canvas Container */}
      <div ref={containerRef} dir="ltr" className="w-full h-full" />

      {/* Loading & Deep-Sync Progress Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3.5 bg-white/85 dark:bg-[#0D121D]/90 backdrop-blur-xs px-6">
          <div className="w-7 h-7 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <div className="w-full max-w-sm text-center space-y-2">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
              {syncProgress
                ? `در حال همگام‌سازی تاریخچه ${pairLabel} (${syncProgress.loaded.toLocaleString('en-US')} از ${syncProgress.target.toLocaleString('en-US')} کندل)`
                : `در حال دریافت کندل‌های تاریخی ${pairLabel}...`}
            </p>
            {syncProgress && (
              <>
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-[#1E2636] overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-200"
                    style={{ width: `${Math.max(4, syncProgress.pct)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {syncProgress.fromCache
                    ? 'خواندن سریع از کش دیسک سرور'
                    : `منبع: ${syncProgress.source} · ${syncProgress.pct}% (در دیسک کش می‌شود)`}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Error State */}
      {error && !isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/95 dark:bg-[#0D121D]/95 px-6 text-center">
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
            خطا در دریافت دیتای تاریخی چارت
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md font-mono-num" dir="ltr">
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            تلاش مجدد
          </button>
        </div>
      )}
    </div>
  );
}
