import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  LineStyle,
  createChart,
  type AreaData,
  type IChartApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Crosshair } from 'lucide-react';

function formatUsd(v: number): string {
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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
}

interface EquityDrawdownPoint {
  time: number;
  equity: number;
  drawdownPct: number; // <= 0 (e.g. -12.45)
  drawdownUsd: number; // <= 0
}

export function EquityChart({ data, initialCapital, isDark, onSelectTime }: EquityChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const onSelectTimeRef = useRef<((time: number) => void) | undefined>(onSelectTime);
  onSelectTimeRef.current = onSelectTime;

  const [showDrawdown, setShowDrawdown] = useState(false);
  const [hoverPoint, setHoverPoint] = useState<EquityDrawdownPoint | null>(null);

  const seriesPoints = useMemo<EquityDrawdownPoint[]>(() => {
    if (data.length === 0) return [];
    let peak = Math.max(initialCapital, data[0].value, 1e-9);
    const out: EquityDrawdownPoint[] = new Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const pt = data[i];
      if (pt.value > peak) peak = pt.value;
      const ddUsd = pt.value - peak; // <= 0
      const ddPct = peak > 0 ? (ddUsd / peak) * 100 : 0;
      out[i] = {
        time: pt.time,
        equity: pt.value,
        drawdownPct: Math.min(0, Math.round(ddPct * 100) / 100),
        drawdownUsd: Math.min(0, Math.round(ddUsd * 100) / 100),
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el || seriesPoints.length === 0) return;

    const pointByTime = new Map<number, EquityDrawdownPoint>();
    for (let i = 0; i < seriesPoints.length; i++) {
      pointByTime.set(seriesPoints[i].time, seriesPoints[i]);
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
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });

    const formattedEquity: AreaData<Time>[] = seriesPoints.map((pt) => ({
      time: pt.time as UTCTimestamp,
      value: pt.equity,
    }));
    equitySeries.setData(formattedEquity);

    equitySeries.createPriceLine({
      price: initialCapital,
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
        value: pt.drawdownPct,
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
  }, [seriesPoints, summary.isPositive, initialCapital, isDark, showDrawdown]);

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
      {/* Legend, Live Hover Readout & Drawdown Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50/80 dark:bg-[#111622]">
        <div className="flex flex-wrap items-center gap-3">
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
                : 'border-slate-200 dark:border-[#1E2636] text-slate-400 dark:text-slate-500'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-xs ${showDrawdown ? 'bg-rose-500' : 'bg-slate-400'}`} />
            <span>{hoverPoint ? 'دراوداون:' : 'حداکثر دراوداون:'}</span>
            <span dir="ltr" className="font-mono-num tabular-nums font-semibold">
              {displayDdPct.toFixed(2)}% ({formatUsd(displayDdUsd)})
            </span>
          </button>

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
