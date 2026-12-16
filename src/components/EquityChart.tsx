import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type AreaData,
  type IChartApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { ChevronDown, ChevronUp, Crosshair, Flame, ShieldCheck } from 'lucide-react';
import type { LiquidationEvent, MarginMode } from '../types/market';
import { formatAssetPrice } from '../lib/format';

// lightweight-charts enforces |value| <= 90071992547409.91 (MAX_SAFE_INTEGER / 100)
const LW_MAX_SAFE_VALUE = 9e13;

function formatCompactUsd(v: number): string {
  if (!Number.isFinite(v)) return '$∞';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1e18) return `${sign}$${abs.toExponential(2)}`;
  if (abs >= 1e15) return `${sign}$${(abs / 1e15).toFixed(2)}Q`;
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUsd(v: number): string {
  if (!Number.isFinite(v)) return '$∞';
  if (Math.abs(v) >= 1e12) return formatCompactUsd(v);
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function clampLwValue(v: number): number {
  if (!Number.isFinite(v)) return v > 0 ? LW_MAX_SAFE_VALUE : -LW_MAX_SAFE_VALUE;
  if (v > LW_MAX_SAFE_VALUE) return LW_MAX_SAFE_VALUE;
  if (v < -LW_MAX_SAFE_VALUE) return -LW_MAX_SAFE_VALUE;
  return v;
}

function formatDateTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

interface EquityChartProps {
  data: { time: number; value: number }[];
  initialCapital: number;
  isDark: boolean;
  onSelectTime?: (time: number) => void;
  // Compact Leverage & Liquidation Simulator controls (inline next to Drawdown)
  liquidationEnabled?: boolean;
  leverage?: number;
  marginMode?: MarginMode;
  liquidations?: LiquidationEvent[];
  onLiquidationChange?: (patch: {
    liquidationEnabled?: boolean;
    leverage?: number;
    marginMode?: MarginMode;
  }) => void;
}

interface EquityDrawdownPoint {
  time: number;
  equity: number;
  drawdownPct: number; // <= 0 (e.g. -12.45)
  drawdownUsd: number; // <= 0
}

export function EquityChart({
  data,
  initialCapital,
  isDark,
  onSelectTime,
  liquidationEnabled = false,
  leverage = 10,
  marginMode = 'isolated',
  liquidations = [],
  onLiquidationChange,
}: EquityChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const onSelectTimeRef = useRef<((time: number) => void) | undefined>(onSelectTime);
  onSelectTimeRef.current = onSelectTime;

  const [showDrawdown, setShowDrawdown] = useState(false);
  const [showLiqLocations, setShowLiqLocations] = useState(true);
  const [leverageDraft, setLeverageDraft] = useState<string>(String(leverage));
  const [hoverPoint, setHoverPoint] = useState<EquityDrawdownPoint | null>(null);

  useEffect(() => {
    setLeverageDraft(String(leverage));
  }, [leverage]);

  const seriesPoints = useMemo<EquityDrawdownPoint[]>(() => {
    if (data.length === 0) return [];
    const safeInit = Number.isFinite(initialCapital) && initialCapital > 0 ? initialCapital : 0;
    const firstVal = Number.isFinite(data[0].value) ? data[0].value : safeInit;
    let peak = Math.max(safeInit, firstVal, 1e-9);
    const out: EquityDrawdownPoint[] = new Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const pt = data[i];
      const eq = Number.isFinite(pt.value) ? pt.value : peak;
      if (eq > peak) peak = eq;
      const ddUsd = eq - peak; // <= 0
      const ddPct = peak > 0 ? (ddUsd / peak) * 100 : 0;
      out[i] = {
        time: pt.time,
        equity: eq,
        drawdownPct: Math.max(-100, Math.min(0, Math.round(ddPct * 100) / 100)),
        drawdownUsd: Number.isFinite(ddUsd) ? Math.min(0, Math.round(ddUsd * 100) / 100) : 0,
      };
    }
    return out;
  }, [data, initialCapital]);

  const summary = useMemo(() => {
    if (seriesPoints.length === 0) {
      return {
        finalEquity: initialCapital,
        maxDrawdownPct: 0,
        maxDrawdownUsd: 0,
        isPositive: true,
      };
    }
    let minDdPct = 0;
    let minDdUsd = 0;
    for (let i = 0; i < seriesPoints.length; i++) {
      if (seriesPoints[i].drawdownPct < minDdPct) {
        minDdPct = seriesPoints[i].drawdownPct;
      }
      if (seriesPoints[i].drawdownUsd < minDdUsd) {
        minDdUsd = seriesPoints[i].drawdownUsd;
      }
    }
    const finalEquity = seriesPoints[seriesPoints.length - 1].equity;
    return {
      finalEquity,
      maxDrawdownPct: minDdPct,
      maxDrawdownUsd: minDdUsd,
      isPositive: finalEquity >= initialCapital,
    };
  }, [seriesPoints, initialCapital]);

  const totalLiqLossUsd = useMemo(
    () => liquidations.reduce((sum, item) => sum + (Number.isFinite(item.lossUsd) ? item.lossUsd : 0), 0),
    [liquidations]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || seriesPoints.length === 0) return;

    const pointByTime = new Map<number, EquityDrawdownPoint>();
    let maxAbsEquity = Math.abs(Number.isFinite(initialCapital) ? initialCapital : 0);
    for (let i = 0; i < seriesPoints.length; i++) {
      const pt = seriesPoints[i];
      pointByTime.set(pt.time, pt);
      const absEq = Math.abs(pt.equity);
      if (Number.isFinite(absEq) && absEq > maxAbsEquity) {
        maxAbsEquity = absEq;
      }
    }

    // Dynamically scale extreme compounding curves so values always stay safely within lightweight-charts limits
    let scaleDivisor = 1;
    if (maxAbsEquity > 1e12) {
      const exp = Math.ceil(Math.log10(maxAbsEquity / 1e9) / 3) * 3;
      scaleDivisor = Math.pow(10, Math.max(3, exp));
    }

    const resolveNearestPoint = (targetTime: number): EquityDrawdownPoint => {
      const exact = pointByTime.get(targetTime);
      if (exact) return exact;
      let lo = 0;
      let hi = seriesPoints.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (seriesPoints[mid].time < targetTime) lo = mid + 1;
        else hi = mid;
      }
      if (
        lo > 0 &&
        Math.abs(seriesPoints[lo - 1].time - targetTime) <
          Math.abs(seriesPoints[lo].time - targetTime)
      ) {
        return seriesPoints[lo - 1];
      }
      return seriesPoints[lo];
    };

    // Distinct colors so Equity and Drawdown never visually clash
    const equityLineColor = summary.isPositive ? '#10B981' : '#3B82F6';
    const equityTopColor = summary.isPositive
      ? 'rgba(16, 185, 129, 0.24)'
      : 'rgba(59, 130, 246, 0.24)';
    const equityBottomColor = summary.isPositive
      ? 'rgba(16, 185, 129, 0.01)'
      : 'rgba(59, 130, 246, 0.01)';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 265,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#111622' : '#F8FAFC' },
        textColor: isDark ? '#94A3B8' : '#475569',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148, 163, 184, 0.05)' : 'rgba(15, 23, 42, 0.05)' },
        horzLines: { color: isDark ? 'rgba(148, 163, 184, 0.05)' : 'rgba(15, 23, 42, 0.05)' },
      },
      rightPriceScale: {
        visible: true,
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        scaleMargins: showDrawdown
          ? { top: 0.07, bottom: 0.34 }
          : { top: 0.08, bottom: 0.08 },
      },
      leftPriceScale: {
        visible: showDrawdown,
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        scaleMargins: { top: 0.68, bottom: 0.04 },
      },
      timeScale: {
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.4)',
          style: LineStyle.Dashed,
          width: 1,
        },
        horzLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(71, 85, 105, 0.3)',
          style: LineStyle.Dashed,
          width: 1,
        },
      },
    });

    // 1. Equity Curve (Right Axis, $)
    const equitySeries = chart.addSeries(AreaSeries, {
      priceScaleId: 'right',
      lineColor: equityLineColor,
      topColor: equityTopColor,
      bottomColor: equityBottomColor,
      lineWidth: 2,
      priceFormat:
        scaleDivisor > 1 || maxAbsEquity >= 1e9
          ? {
              type: 'custom',
              minMove: 0.01,
              formatter: (price: number) => formatCompactUsd(price * scaleDivisor),
            }
          : { type: 'price', precision: 2, minMove: 0.01 },
    });

    const formattedEquity: AreaData<Time>[] = seriesPoints.map((pt) => ({
      time: pt.time as UTCTimestamp,
      value: clampLwValue(pt.equity / scaleDivisor),
    }));
    equitySeries.setData(formattedEquity);

    // Highlight exact liquidation points directly on the Equity Curve
    if (liquidationEnabled && liquidations.length > 0) {
      const markerByTime = new Map<number, SeriesMarker<Time>>();
      for (let i = 0; i < liquidations.length; i++) {
        const liq = liquidations[i];
        const snapped = resolveNearestPoint(liq.time);
        const existing = markerByTime.get(snapped.time);
        if (!existing) {
          markerByTime.set(snapped.time, {
            time: snapped.time as UTCTimestamp,
            position: 'aboveBar',
            color: '#EF4444',
            shape: 'circle',
            text: `LIQ #${liq.tradeId}`,
          });
        }
      }
      const sortedLiqMarkers = Array.from(markerByTime.values()).sort(
        (a, b) => Number(a.time) - Number(b.time)
      );
      createSeriesMarkers(equitySeries, sortedLiqMarkers);
    }

    const safeInitLinePrice = clampLwValue(
      (Number.isFinite(initialCapital) ? initialCapital : 0) / scaleDivisor
    );
    equitySeries.createPriceLine({
      price: safeInitLinePrice,
      color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.4)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'سرمایه اولیه',
    });

    // 2. Drawdown Curve (Left Axis, %, crimson/rose hanging down from 0%)
    if (showDrawdown) {
      const drawdownSeries = chart.addSeries(AreaSeries, {
        priceScaleId: 'left',
        lineColor: '#F43F5E',
        topColor: 'rgba(244, 63, 94, 0.30)',
        bottomColor: 'rgba(244, 63, 94, 0.04)',
        invertFilledArea: true,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: true,
        priceFormat: {
          type: 'custom',
          minMove: 0.01,
          formatter: (price: number) => `${price.toFixed(2)}%`,
        },
      });

      const formattedDrawdown: AreaData<Time>[] = seriesPoints.map((pt) => ({
        time: pt.time as UTCTimestamp,
        value: clampLwValue(pt.drawdownPct),
      }));
      drawdownSeries.setData(formattedDrawdown);

      drawdownSeries.createPriceLine({
        price: 0,
        color: isDark ? 'rgba(244, 63, 94, 0.32)' : 'rgba(225, 29, 72, 0.28)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: '',
      });
    }

    // Live hover readout
    chart.subscribeCrosshairMove((param) => {
      if (!param.point || param.point.x < 0 || param.point.y < 0) {
        setHoverPoint(null);
        return;
      }
      if (typeof param.time === 'number') {
        setHoverPoint(resolveNearestPoint(param.time));
        return;
      }
      const logical = chart.timeScale().coordinateToLogical(param.point.x);
      if (logical !== null && Number.isFinite(logical)) {
        const idx = Math.max(0, Math.min(seriesPoints.length - 1, Math.round(logical)));
        setHoverPoint(seriesPoints[idx]);
      } else {
        setHoverPoint(null);
      }
    });

    // Click anywhere on Equity/Drawdown chart to jump main chart to that exact timestamp
    chart.subscribeClick((param) => {
      const cb = onSelectTimeRef.current;
      if (!cb) return;

      if (typeof param.time === 'number' && Number.isFinite(param.time)) {
        cb(param.time);
        return;
      }

      if (param.point) {
        const coordTime = chart.timeScale().coordinateToTime(param.point.x);
        if (typeof coordTime === 'number' && Number.isFinite(coordTime)) {
          cb(coordTime);
          return;
        }
        const logical = chart.timeScale().coordinateToLogical(param.point.x);
        if (logical !== null && Number.isFinite(logical)) {
          const idx = Math.max(0, Math.min(seriesPoints.length - 1, Math.round(logical)));
          cb(seriesPoints[idx].time);
        }
      }
    });

    chart.timeScale().fitContent();
    chartRef.current = chart;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({
            width: entry.contentRect.width,
            height: entry.contentRect.height || 265,
          });
        }
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      setHoverPoint(null);
    };
  }, [seriesPoints, summary.isPositive, initialCapital, isDark, showDrawdown, liquidationEnabled, liquidations]);

  const commitLeverage = (raw: string) => {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) {
      setLeverageDraft(String(leverage));
      return;
    }
    const clamped = Math.max(1, Math.min(125, parsed));
    setLeverageDraft(String(clamped));
    if (clamped !== leverage) {
      onLiquidationChange?.({ leverage: clamped });
    }
  };

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[265px] rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#111622] text-xs text-slate-500 dark:text-slate-400">
        داده‌ای برای نمایش نمودار رشد سرمایه وجود ندارد.
      </div>
    );
  }

  const displayEquity = hoverPoint ? hoverPoint.equity : summary.finalEquity;
  const displayDdPct = hoverPoint ? hoverPoint.drawdownPct : summary.maxDrawdownPct;
  const displayDdUsd = hoverPoint ? hoverPoint.drawdownUsd : summary.maxDrawdownUsd;
  const equitySwatchClass = summary.isPositive ? 'bg-emerald-500' : 'bg-blue-500';
  const equityTextClass = summary.isPositive
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-blue-600 dark:text-blue-400';

  return (
    <div className="space-y-2">
      {/* Legend, Live Hover Readout, Drawdown Toggle & Compact Liquidation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50/80 dark:bg-[#111622]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-xs ${equitySwatchClass}`} />
            <span className="text-slate-600 dark:text-slate-400">روند سرمایه:</span>
            <span dir="ltr" className={`font-mono-num tabular-nums font-semibold ${equityTextClass}`}>
              {formatUsd(displayEquity)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowDrawdown((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              showDrawdown
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-xs ${showDrawdown ? 'bg-rose-500' : 'bg-slate-400'}`} />
            <span>{hoverPoint ? 'دراوداون:' : 'حداکثر دراوداون:'}</span>
            <span dir="ltr" className="font-mono-num tabular-nums font-semibold">
              {displayDdPct.toFixed(2)}% ({formatUsd(displayDdUsd)})
            </span>
          </button>

          {/* Compact Liquidation & Leverage Simulator right next to Drawdown */}
          {onLiquidationChange && (
            <div
              className={`inline-flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded border transition-colors ${
                liquidationEnabled
                  ? liquidations.length > 0
                    ? 'border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => onLiquidationChange({ liquidationEnabled: !liquidationEnabled })}
                title="شبیه‌سازی لیکوییدیشن پوزیشن‌ها در بکتست با اهرم و حالت کراس/ایزوله"
                className="inline-flex items-center gap-1 font-medium cursor-pointer"
              >
                <span
                  className={`w-3 h-3 rounded-xs border flex items-center justify-center transition-colors ${
                    liquidationEnabled
                      ? 'border-rose-500 bg-rose-500 text-white'
                      : 'border-slate-400/70 bg-transparent'
                  }`}
                >
                  {liquidationEnabled && <Flame className="w-2 h-2" />}
                </span>
                <span>لیکوییدیشن</span>
              </button>

              {liquidationEnabled && (
                <>
                  <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" />
                  <label className="inline-flex items-center gap-1" title="اهرم معاملاتی (1 تا 125)">
                    <span className="text-[10px] opacity-80">اهرم</span>
                    <input
                      type="number"
                      min={1}
                      max={125}
                      step={1}
                      dir="ltr"
                      value={leverageDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLeverageDraft(val);
                        const num = Math.round(Number(val));
                        if (Number.isFinite(num) && num >= 1 && num <= 125) {
                          onLiquidationChange({ leverage: num });
                        }
                      }}
                      onBlur={(e) => commitLeverage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitLeverage(leverageDraft);
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-11 px-1 py-0 text-center text-[11px] font-mono-num font-bold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-[10px] font-mono-num font-bold opacity-80">x</span>
                  </label>

                  <div
                    className="inline-flex items-center rounded border border-slate-300/80 dark:border-slate-700 overflow-hidden bg-white/70 dark:bg-[#0B0F19]"
                    role="group"
                    aria-label="حالت مارجین"
                  >
                    <button
                      type="button"
                      onClick={() => onLiquidationChange({ marginMode: 'isolated' })}
                      className={`px-1.5 py-0 text-[10px] font-semibold transition-colors cursor-pointer ${
                        marginMode === 'isolated'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      ایزوله
                    </button>
                    <button
                      type="button"
                      onClick={() => onLiquidationChange({ marginMode: 'cross' })}
                      className={`px-1.5 py-0 text-[10px] font-semibold transition-colors cursor-pointer ${
                        marginMode === 'cross'
                          ? 'bg-rose-500 text-white'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      کراس
                    </button>
                  </div>

                  <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" />
                  {liquidations.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowLiqLocations((v) => !v)}
                      title="نمایش یا مخفی کردن لیست نقاط لیکویید"
                      className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-rose-600 text-white font-semibold cursor-pointer hover:bg-rose-500 transition-colors"
                    >
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      <span className="font-mono-num tabular-nums">{liquidations.length} بار</span>
                      {showLiqLocations ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span>۰ (امن)</span>
                    </span>
                  )}
                </>
              )}
            </div>
          )}

          {hoverPoint && (
            <span
              dir="ltr"
              className="font-mono-num tabular-nums text-slate-500 dark:text-slate-400"
            >
              {formatDateTime(hoverPoint.time)}
            </span>
          )}
        </div>

        {onSelectTime && (
          <div className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            <Crosshair className="w-3 h-3 text-blue-500 shrink-0" />
            <span>کلیک روی نمودار برای نمایش زمان روی چارت</span>
          </div>
        )}
      </div>

      {/* Compact Liquidation Locations Panel (Where & How Many Times) */}
      {liquidationEnabled && liquidations.length > 0 && showLiqLocations && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/5 dark:bg-rose-950/20 px-2.5 py-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
              <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span>
                پوزیشن در {liquidations.length.toLocaleString('en-US')} نقطه لیکویید شد (اهرم{' '}
                <span dir="ltr" className="font-mono-num">
                  {leverage}x
                </span>{' '}
                · {marginMode === 'cross' ? 'کراس' : 'ایزوله'})
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10.5px] text-rose-600/90 dark:text-rose-300/90">
              <span>
                زیان لیکویید:{' '}
                <strong dir="ltr" className="font-mono-num">
                  -{formatUsd(totalLiqLossUsd)}
                </strong>
              </span>
              {onSelectTime && <span className="opacity-75">· روی هر مورد کلیک کنید تا روی چارت نمایش داده شود</span>}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
            {liquidations.map((liq, idx) => (
              <button
                key={`${liq.tradeId}-${liq.time}-${idx}`}
                type="button"
                onClick={() => onSelectTime?.(liq.time)}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-rose-500/30 bg-white/90 dark:bg-[#111622] hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[10.5px] transition-colors cursor-pointer"
                title={`معامله #${liq.tradeId} · کلیک برای مشاهده کندل لیکویید روی چارت`}
              >
                <span className="font-mono-num font-bold text-rose-600 dark:text-rose-400">
                  #{liq.tradeId}
                </span>
                <span
                  className={`px-1 rounded text-[9.5px] font-bold ${
                    liq.direction === 'long'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {liq.direction === 'long' ? 'Long' : 'Short'}
                </span>
                <span dir="ltr" className="font-mono-num text-slate-600 dark:text-slate-300">
                  {formatDateTime(liq.time)}
                </span>
                <span dir="ltr" className="font-mono-num text-slate-500 dark:text-slate-400">
                  ${formatAssetPrice(liq.entryPrice)} →{' '}
                  <strong className="text-rose-600 dark:text-rose-400">
                    ${formatAssetPrice(liq.liquidationPrice)}
                  </strong>
                </span>
                <span dir="ltr" className="font-mono-num font-semibold text-rose-600 dark:text-rose-400">
                  (-{formatUsd(liq.lossUsd)})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dual-Axis Equity + Drawdown Chart Canvas */}
      <div
        ref={containerRef}
        dir="ltr"
        title={onSelectTime ? 'کلیک روی نمودار برای نمایش زمان روی چارت' : undefined}
        className={`w-full h-[265px] rounded-lg overflow-hidden border border-slate-200 dark:border-[#1E2636] ${
          onSelectTime ? 'cursor-pointer' : ''
        }`}
      />
    </div>
  );
}
