import { useEffect, useRef } from 'react';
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

interface EquityChartProps {
  data: { time: number; value: number }[];
  initialCapital: number;
  isDark: boolean;
}

export function EquityChart({ data, initialCapital, isDark }: EquityChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || data.length === 0) return;

    const finalVal = data[data.length - 1]?.value ?? initialCapital;
    const isPositive = finalVal >= initialCapital;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 220,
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
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
      },
      timeScale: {
        borderColor: isDark ? '#1E2636' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor: isPositive ? '#10B981' : '#F43F5E',
      topColor: isPositive ? 'rgba(16, 185, 129, 0.25)' : 'rgba(244, 63, 94, 0.25)',
      bottomColor: isPositive ? 'rgba(16, 185, 129, 0.01)' : 'rgba(244, 63, 94, 0.01)',
      lineWidth: 2,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });

    const formatted: AreaData<Time>[] = data.map((pt) => ({
      time: pt.time as UTCTimestamp,
      value: pt.value,
    }));

    areaSeries.setData(formatted);
    areaSeries.createPriceLine({
      price: initialCapital,
      color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.4)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'سرمایه اولیه',
    });

    chart.timeScale().fitContent();
    chartRef.current = chart;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({
            width: entry.contentRect.width,
            height: entry.contentRect.height || 220,
          });
        }
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [data, initialCapital, isDark]);

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[220px] rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#111622] text-xs text-slate-500 dark:text-slate-400">
        داده‌ای برای نمایش نمودار رشد سرمایه وجود ندارد.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="w-full h-[220px] rounded-lg overflow-hidden border border-slate-200 dark:border-[#1E2636]"
    />
  );
}
