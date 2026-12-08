import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import type {
  BacktestResult,
  BacktestSettings,
  MarketPair,
  StrategyPreset,
  Timeframe,
  TradeRecord,
} from '../types/market';
import { STRATEGY_PRESETS } from '../lib/presets';
import { formatAssetPrice } from '../lib/format';
import { EquityChart } from './EquityChart';

export type PanelTab = 'editor' | 'metrics' | 'trades';
export type BacktestMode = 'chart' | 'range';

export interface RangeBacktestConfig {
  interval: Timeframe;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface RangeProgress {
  stage: 'downloading' | 'running';
  completedMonths?: number;
  totalMonths?: number;
  currentMonth?: string;
  candlesLoaded: number;
  pct: number;
  unit?: 'month' | 'page';
}

const TRADES_PER_PAGE = 50;
const RANGE_TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

interface StrategyPanelProps {
  activePair: MarketPair;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  backtestMode: BacktestMode;
  onBacktestModeChange: (mode: BacktestMode) => void;
  rangeConfig: RangeBacktestConfig;
  onRangeConfigChange: (cfg: RangeBacktestConfig) => void;
  isRangeRunning: boolean;
  rangeProgress: RangeProgress | null;
  rangeError: string | null;
  onRunRangeBacktest: () => void;
  onCancelRangeBacktest: () => void;
  script: string;
  onScriptChange: (code: string) => void;
  activePresetId: string;
  onSelectPreset: (preset: StrategyPreset) => void;
  settings: BacktestSettings;
  onSettingsChange: (next: BacktestSettings) => void;
  result: BacktestResult | null;
  onRunBacktest: () => void;
  onFocusTrade: (entryTime: number) => void;
  testedCandleCount: number;
  testedTimeframe: Timeframe;
  dateSpanLabel: string | null;
  isDark: boolean;
}

function formatUsd(v: number, signed = false): string {
  const abs = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (signed) {
    return `${v >= 0 ? '+' : '-'}$${abs}`;
  }
  return `$${abs}`;
}

function formatDateTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftMonthsAgoIso(months: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

function shiftDaysAgoIso(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function StrategyPanel({
  activePair,
  activeTab,
  onTabChange,
  backtestMode,
  onBacktestModeChange,
  rangeConfig,
  onRangeConfigChange,
  isRangeRunning,
  rangeProgress,
  rangeError,
  onRunRangeBacktest,
  onCancelRangeBacktest,
  script,
  onScriptChange,
  activePresetId,
  onSelectPreset,
  settings,
  onSettingsChange,
  result,
  onRunBacktest,
  onFocusTrade,
  testedCandleCount,
  testedTimeframe,
  dateSpanLabel,
  isDark,
}: StrategyPanelProps) {
  const [directionFilter, setDirectionFilter] = useState<'all' | 'long' | 'short'>('all');
  const [page, setPage] = useState(1);

  const todayIso = useMemo(() => getTodayIso(), []);
  const lineCount = useMemo(() => Math.max(12, script.split('\n').length), [script]);

  const filteredTrades = useMemo<TradeRecord[]>(() => {
    if (!result) return [];
    if (directionFilter === 'all') return result.trades;
    return result.trades.filter((t) => t.direction === directionFilter);
  }, [result, directionFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTrades.length / TRADES_PER_PAGE));

  useEffect(() => {
    setPage(1);
  }, [directionFilter, result]);

  const pagedTrades = useMemo(() => {
    const start = (page - 1) * TRADES_PER_PAGE;
    return filteredTrades.slice(start, start + TRADES_PER_PAGE);
  }, [filteredTrades, page]);

  const updateNumSetting = (key: keyof BacktestSettings, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      onSettingsChange({ ...settings, [key]: parsed });
    }
  };

  const applyQuickRange = (startDate: string) => {
    onRangeConfigChange({ ...rangeConfig, startDate, endDate: todayIso });
  };

  const activeError = backtestMode === 'range' && rangeError ? rangeError : result?.error;

  return (
    <section className="w-full bg-slate-50 dark:bg-[#0B0F17]">
      {/* Docked Panel Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 border-b border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-[#1E2636]">
            <button
              type="button"
              onClick={() => onTabChange('editor')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'editor'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              ادیتور Pine Script v5
            </button>
            <button
              type="button"
              onClick={() => onTabChange('metrics')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'metrics'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              آمار و نمودار سرمایه
            </button>
            <button
              type="button"
              onClick={() => onTabChange('trades')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'trades'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              لیست معاملات ({(result?.metrics.totalTrades ?? 0).toLocaleString('en-US')})
            </button>
          </div>

          {/* Always-visible Backtest Scope Toggle (Chart vs Custom Date Range) */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-[#1E2636]">
            <button
              type="button"
              onClick={() => onBacktestModeChange('chart')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                backtestMode === 'chart'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              کندل‌های چارت
            </button>
            <button
              type="button"
              onClick={() => onBacktestModeChange('range')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                backtestMode === 'range'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              بازه تاریخ دستی
            </button>
          </div>
        </div>

        {/* Clean Unboxed Quick Summary Metadata */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          {result && !result.error && (
            <div className="flex flex-wrap items-center gap-3">
              <span>{result.strategyName}</span>
              <span aria-hidden="true">·</span>
              <span
                dir="ltr"
                className={`font-mono-num font-semibold ${
                  result.metrics.netProfit >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatUsd(result.metrics.netProfit, true)} ({result.metrics.netProfitPct >= 0 ? '+' : ''}
                {result.metrics.netProfitPct.toFixed(2)}%)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">برد {result.metrics.winRate.toFixed(1)}%</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {testedCandleCount.toLocaleString('en-US')} کندل ({testedTimeframe})
              </span>
              {dateSpanLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono-num hidden sm:inline">
                    {dateSpanLabel}
                  </span>
                </>
              )}
            </div>
          )}

          {isRangeRunning ? (
            <button
              type="button"
              onClick={onCancelRangeBacktest}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3 h-3 fill-current" />
              توقف بکتست
            </button>
          ) : (
            <button
              type="button"
              onClick={backtestMode === 'range' ? onRunRangeBacktest : onRunBacktest}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {backtestMode === 'range' ? 'دانلود دیتا و اجرای بکتست' : 'بروزرسانی بکتست'}
            </button>
          )}
        </div>
      </div>

      {/* Dedicated Custom Date-Range Bar (visible across all tabs for BOTH CEX and DEX pairs) */}
      {backtestMode === 'range' && (
        <div className="px-5 py-3 border-b border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0E1420] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span>از تاریخ:</span>
                <input
                  type="date"
                  min={activePair.marketType === 'dex' ? shiftDaysAgoIso(180) : '2017-08-17'}
                  max={todayIso}
                  value={rangeConfig.startDate}
                  onChange={(e) => onRangeConfigChange({ ...rangeConfig, startDate: e.target.value })}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num text-xs focus:outline-none focus:border-blue-500"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span>تا تاریخ:</span>
                <input
                  type="date"
                  min={activePair.marketType === 'dex' ? shiftDaysAgoIso(180) : '2017-08-17'}
                  max={todayIso}
                  value={rangeConfig.endDate}
                  onChange={(e) => onRangeConfigChange({ ...rangeConfig, endDate: e.target.value })}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num text-xs focus:outline-none focus:border-blue-500"
                />
              </label>

              <div
                dir="ltr"
                className="flex items-center gap-0.5 p-0.5 rounded-md bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]"
                title="تایم‌فریم بکتست بازه دستی"
              >
                {RANGE_TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => onRangeConfigChange({ ...rangeConfig, interval: tf })}
                    className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors whitespace-nowrap ${
                      rangeConfig.interval === tf
                        ? 'bg-slate-900 dark:bg-[#1E293B] text-white'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activePair.marketType === 'dex' ? (
                <>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftDaysAgoIso(178))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۶ ماه اخیر (حداکثر DEX)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftMonthsAgoIso(3))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۳ ماه اخیر
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftMonthsAgoIso(1))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۱ ماه اخیر
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftDaysAgoIso(7))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۷ روز اخیر
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => applyQuickRange('2019-01-01')}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    از ۲۰۱۹ تا الان
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange('2021-01-01')}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    از ۲۰۲۱ تا الان
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftMonthsAgoIso(12))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۱ سال اخیر
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRange(shiftMonthsAgoIso(3))}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors whitespace-nowrap"
                  >
                    ۳ ماه اخیر
                  </button>
                </>
              )}
            </div>
          </div>

          {activePair.marketType === 'dex' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              بکتست تاریخی DEX فقط روی سرور و بدون سنگین کردن چارت اجرا می‌شود (تا ۱۸۰ روز اخیر از GeckoTerminal با کش خودکار روی دیسک؛ روی تایم‌فریم‌های 15m و 1h بسیار سریع‌تر است).
            </p>
          )}
        </div>
      )}

      {/* Live Progress Bar for Custom Date-Range Server Backtest */}
      {isRangeRunning && rangeProgress && (
        <div className="mx-5 mt-4 p-3.5 rounded-lg border border-blue-500/30 bg-blue-500/8 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-100">
              {rangeProgress.stage === 'downloading'
                ? rangeProgress.unit === 'page'
                  ? `در حال دریافت تاریخچه آنچین DEX برای بکتست (بسته ${rangeProgress.completedMonths ?? 0} از ${rangeProgress.totalMonths ?? 0}${
                      rangeProgress.currentMonth ? ` · تا ${rangeProgress.currentMonth}` : ''
                    })`
                  : `در حال دریافت آرشیو تاریخی (${rangeProgress.completedMonths ?? 0} از ${rangeProgress.totalMonths ?? 0} ماه${
                      rangeProgress.currentMonth ? ` · ${rangeProgress.currentMonth}` : ''
                    })`
                : `در حال اجرای موتور Pine Script روی ${rangeProgress.candlesLoaded.toLocaleString('en-US')} کندل...`}
            </span>
            <span className="font-mono-num text-slate-600 dark:text-slate-300">
              {rangeProgress.candlesLoaded.toLocaleString('en-US')} کندل · {rangeProgress.pct}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-[#1E2636] overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-200"
              style={{ width: `${Math.max(4, rangeProgress.pct)}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            کندل‌های دانلودشده روی دیسک سرور کش می‌شوند تا بکتست‌های بعدی در کسری از ثانیه اجرا شوند.
          </p>
        </div>
      )}

      {/* Error Banner */}
      {activeError && (
        <div className="mx-5 mt-4 flex items-start gap-2.5 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">خطا در اجرای بکتست:</p>
            <p className="mt-0.5 opacity-90">{activeError}</p>
          </div>
        </div>
      )}

      {/* TAB 1: Pine Script v5 Editor, Custom Date Range & Risk Config */}
      {activeTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-5">
          {/* Code Editor Column */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">استراتژی‌های آماده:</span>
                {STRATEGY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectPreset(preset)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      activePresetId === preset.id
                        ? 'bg-blue-600/10 border-blue-500/50 text-blue-700 dark:text-blue-400'
                        : 'bg-white dark:bg-[#111622] border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const current = STRATEGY_PRESETS.find((p) => p.id === activePresetId) ?? STRATEGY_PRESETS[0];
                  onSelectPreset(current);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                title="بازگردانی کد پیش‌فرض"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                بازنشانی کد
              </button>
            </div>

            <div
              dir="ltr"
              className="flex rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0D121D] overflow-hidden focus-within:border-blue-500/60 transition-colors"
            >
              <div
                aria-hidden="true"
                className="select-none py-3.5 px-3 text-right font-mono-num text-xs leading-6 text-slate-400 dark:text-slate-600 bg-slate-50 dark:bg-[#0A0E17] border-r border-slate-200 dark:border-[#1E2636]"
              >
                {Array.from({ length: lineCount }, (_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={script}
                onChange={(e) => onScriptChange(e.target.value)}
                spellCheck={false}
                rows={Math.min(22, Math.max(15, lineCount))}
                aria-label="ویرایشگر کد Pine Script v5"
                className="w-full py-3.5 px-4 bg-transparent font-mono-num text-xs leading-6 text-slate-800 dark:text-slate-100 focus:outline-none resize-y"
              />
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              توابع پشتیبانی‌شده (قابل اجرا روی میلیون‌ها کندل از ۲۰۱۷ تا امروز):{' '}
              <span dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-300">
                ta.ema, ta.sma, ta.rsi, ta.atr, ta.bb, ta.macd, ta.highest, ta.lowest, ta.crossover, ta.crossunder, plot, strategy.entry, strategy.close
              </span>
            </p>
          </div>

          {/* Right Settings Column: Risk Management */}
          <div className="lg:col-span-4 flex flex-col gap-4 p-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] h-fit">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                مدیریت سرمایه و ریسک
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {backtestMode === 'range'
                  ? `بکتست سرور روی بازه ${rangeConfig.startDate} تا ${rangeConfig.endDate} (${rangeConfig.interval})`
                  : `بکتست فوری روی ${testedCandleCount.toLocaleString('en-US')} کندل چارت (${testedTimeframe})`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">سرمایه اولیه (USDT)</span>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={settings.initialCapital}
                  onChange={(e) => updateNumSetting('initialCapital', e.target.value)}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:border-blue-500"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">حجم هر معامله (%)</span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  step={5}
                  value={settings.positionSizePct}
                  onChange={(e) => updateNumSetting('positionSizePct', e.target.value)}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:border-blue-500"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">کارمزد صرافی (%)</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={settings.commissionPct}
                  onChange={(e) => updateNumSetting('commissionPct', e.target.value)}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:border-blue-500"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">حد ضرر SL (%)</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  value={settings.stopLossPct}
                  onChange={(e) => updateNumSetting('stopLossPct', e.target.value)}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:border-blue-500"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs col-span-2">
                <span className="text-slate-600 dark:text-slate-400">حد سود TP (% · صفر=خاموش)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={settings.takeProfitPct}
                  onChange={(e) => updateNumSetting('takeProfitPct', e.target.value)}
                  dir="ltr"
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:border-blue-500"
                />
              </label>
            </div>

            <label className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-[#1E2636] cursor-pointer">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                مجاز بودن پوزیشن فروش (Short)
              </span>
              <input
                type="checkbox"
                checked={settings.allowShort}
                onChange={(e) => onSettingsChange({ ...settings, allowShort: e.target.checked })}
                className="w-4 h-4 accent-blue-600 rounded"
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 2: Performance Metrics & Equity Curve */}
      {activeTab === 'metrics' && (
        <div className="p-5 space-y-6">
          {!result || result.error ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {backtestMode === 'range'
                ? 'روی «دانلود دیتا و اجرای بکتست» کلیک کنید تا بکتست بازه تاریخی دلخواه شما اجرا شود.'
                : 'ابتدا استراتژی را بدون خطا اجرا کنید تا آمار بکتست محاسبه شود.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">سود / زیان خالص</p>
                  <p
                    dir="ltr"
                    className={`mt-1.5 text-xl font-semibold font-mono-num text-right ${
                      result.metrics.netProfit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatUsd(result.metrics.netProfit, true)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    بازدهی: {result.metrics.netProfitPct >= 0 ? '+' : ''}
                    {result.metrics.netProfitPct.toFixed(2)}%
                  </p>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">درصد برد (Win Rate)</p>
                  <p dir="ltr" className="mt-1.5 text-xl font-semibold font-mono-num text-right text-slate-900 dark:text-slate-100">
                    {result.metrics.winRate.toFixed(1)}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    {result.metrics.winningTrades.toLocaleString('en-US')} برد / {result.metrics.losingTrades.toLocaleString('en-US')} باخت
                  </p>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">ضریب سود (Profit Factor)</p>
                  <p dir="ltr" className="mt-1.5 text-xl font-semibold font-mono-num text-right text-slate-900 dark:text-slate-100">
                    {result.metrics.profitFactor >= 99 ? '∞' : result.metrics.profitFactor.toFixed(2)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    نسبت سود به زیان: {result.metrics.payoffRatio >= 99 ? '∞' : result.metrics.payoffRatio.toFixed(2)}
                  </p>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">حداکثر افت سرمایه (Max DD)</p>
                  <p dir="ltr" className="mt-1.5 text-xl font-semibold font-mono-num text-right text-rose-600 dark:text-rose-400">
                    -{result.metrics.maxDrawdownPct.toFixed(2)}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    معادل {formatUsd(result.metrics.maxDrawdown)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs py-3 px-4 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">سرمایه نهایی:</span>
                  <span dir="ltr" className="mr-2 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {formatUsd(result.metrics.finalEquity)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">بازدهی هولد {activePair.baseSymbol}:</span>
                  <span
                    dir="ltr"
                    className={`mr-2 font-mono-num font-semibold ${
                      result.metrics.buyAndHoldPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {result.metrics.buyAndHoldPct >= 0 ? '+' : ''}
                    {result.metrics.buyAndHoldPct.toFixed(2)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">میانگین معامله سودده:</span>
                  <span dir="ltr" className="mr-2 font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatUsd(result.metrics.avgWin, true)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">میانگین معامله زیان‌ده:</span>
                  <span dir="ltr" className="mr-2 font-mono-num font-semibold text-rose-600 dark:text-rose-400">
                    -{formatUsd(result.metrics.avgLoss)}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    نمودار رشد سرمایه (Equity Curve)
                  </h4>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {backtestMode === 'range' ? 'بازه دستی · ' : ''}
                    {result.metrics.totalTrades.toLocaleString('en-US')} معامله روی{' '}
                    {testedCandleCount.toLocaleString('en-US')} کندل ({testedTimeframe})
                    {dateSpanLabel ? ` · ${dateSpanLabel}` : ''}
                  </span>
                </div>
                <EquityChart
                  data={result.equityCurve}
                  initialCapital={settings.initialCapital}
                  isDark={isDark}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: Paginated High-Speed Trade Log Table */}
      {activeTab === 'trades' && (
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {result && result.metrics.totalTrades > result.trades.length
                ? `نمایش ${result.trades.length.toLocaleString('en-US')} معامله آخر از مجموع ${result.metrics.totalTrades.toLocaleString('en-US')} معامله`
                : 'برای پرش مستقیم به نقطه ورود هر معامله روی چارت، روی ردیف آن کلیک کنید.'}
            </p>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#111622] border border-slate-200 dark:border-[#1E2636]">
              {(['all', 'long', 'short'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirectionFilter(dir)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    directionFilter === dir
                      ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {dir === 'all' ? 'همه' : dir === 'long' ? 'فقط Long' : 'فقط Short'}
                </button>
              ))}
            </div>
          </div>

          {filteredTrades.length === 0 ? (
            <div className="py-12 text-center rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-sm text-slate-500 dark:text-slate-400">
              معامله‌ای با این شرط ثبت نشده است.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622]">
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0D121D]">
                      <th className="py-2.5 px-3 font-medium">#</th>
                      <th className="py-2.5 px-3 font-medium">جهت</th>
                      <th className="py-2.5 px-3 font-medium">زمان ورود</th>
                      <th className="py-2.5 px-3 font-medium">قیمت ورود</th>
                      <th className="py-2.5 px-3 font-medium">زمان خروج</th>
                      <th className="py-2.5 px-3 font-medium">قیمت خروج</th>
                      <th className="py-2.5 px-3 font-medium">دلیل خروج</th>
                      <th className="py-2.5 px-3 font-medium">سود / زیان</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2636]">
                    {pagedTrades.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => {
                          if (backtestMode === 'chart') onFocusTrade(t.entryTime);
                        }}
                        className={`${
                          backtestMode === 'chart' ? 'cursor-pointer' : ''
                        } hover:bg-slate-50 dark:hover:bg-[#161D2C] transition-colors`}
                      >
                        <td className="py-2.5 px-3 font-mono-num text-slate-500">{t.id}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              t.direction === 'long'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.direction === 'long' ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {t.direction === 'long' ? 'Long' : 'Short'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono-num text-slate-600 dark:text-slate-300" dir="ltr">
                          {formatDateTime(t.entryTime)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-num text-slate-900 dark:text-slate-100" dir="ltr">
                          ${formatAssetPrice(t.entryPrice)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-num text-slate-600 dark:text-slate-300" dir="ltr">
                          {formatDateTime(t.exitTime)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-num text-slate-900 dark:text-slate-100" dir="ltr">
                          ${formatAssetPrice(t.exitPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{t.exitReason}</td>
                        <td className="py-2.5 px-3 font-mono-num font-semibold" dir="ltr">
                          <span
                            className={
                              t.pnl >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {formatUsd(t.pnl, true)} ({t.pnlPct >= 0 ? '+' : ''}
                            {t.pnlPct.toFixed(2)}%)
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    صفحه {page} از {totalPages} · {filteredTrades.length.toLocaleString('en-US')} ردیف
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#1A2233] transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                      قبلی
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#1A2233] transition-colors"
                    >
                      بعدی
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
