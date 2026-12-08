import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  Flame,
  Maximize2,
  Moon,
  Play,
  Search,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  DEFAULT_MARKET_PAIR,
  type BacktestResult,
  type BacktestSettings,
  type Candle,
  type MarketPair,
  type StrategyPreset,
  type Ticker24h,
  type Timeframe,
} from './types/market';
import { STRATEGY_PRESETS } from './lib/presets';
import { runPineBacktest } from './lib/pineEngine';
import { formatAssetPrice, formatCompactUsd, truncateAddress } from './lib/format';
import { EthChart, type SyncProgress } from './components/EthChart';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { DexTrendingModal } from './components/DexTrendingModal';
import {
  StrategyPanel,
  type BacktestMode,
  type PanelTab,
  type RangeBacktestConfig,
  type RangeProgress,
} from './components/StrategyPanel';

const TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '30m', label: '30m' },
  { id: '1h', label: '1h' },
  { id: '4h', label: '4h' },
  { id: '1d', label: '1D' },
  { id: '1w', label: '1W' },
];

const HISTORY_DEPTHS: { value: number; label: string }[] = [
  { value: 1500, label: '1.5K' },
  { value: 10000, label: '10K' },
  { value: 50000, label: '50K' },
  { value: 150000, label: '150K' },
  { value: 300000, label: '300K' },
];

const DEFAULT_SETTINGS: BacktestSettings = {
  initialCapital: 10000,
  positionSizePct: 100,
  commissionPct: 0.05,
  stopLossPct: 2.5,
  takeProfitPct: 5,
  allowShort: true,
};

const STORAGE_SCRIPT_KEY = 'ethlab_pine_script_v1';
const STORAGE_SETTINGS_KEY = 'ethlab_bt_settings_v1';
const STORAGE_PAIR_KEY = 'ethlab_active_pair_v1';

function buildMarketQuery(pair: MarketPair): string {
  const params = new URLSearchParams();
  params.set('marketType', pair.marketType);
  if (pair.marketType === 'dex' && pair.chainId && pair.pairAddress) {
    params.set('chainId', pair.chainId);
    params.set('pairAddress', pair.pairAddress);
  } else {
    params.set('symbol', pair.symbol || 'ETHUSDT');
  }
  return params.toString();
}

function decodeBinaryCandles(arrayBuffer: ArrayBuffer): Candle[] {
  const f64 = new Float64Array(arrayBuffer);
  const count = Math.floor(f64.length / 6);
  const candles = new Array<Candle>(count);
  for (let i = 0; i < count; i++) {
    const off = i * 6;
    candles[i] = {
      time: f64[off],
      open: f64[off + 1],
      high: f64[off + 2],
      low: f64[off + 3],
      close: f64[off + 4],
      volume: f64[off + 5],
    };
  }
  return candles;
}

function formatShortDate(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below handles restricted iframe clipboard permissions
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [activePair, setActivePair] = useState<MarketPair>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PAIR_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as MarketPair;
        if (parsed && parsed.id && parsed.displayPair && parsed.marketType) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_MARKET_PAIR;
  });
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isTrendingOpen, setIsTrendingOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<'base' | 'quote' | 'pair' | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [historyLimit, setHistoryLimit] = useState<number>(1500);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [dataSource, setDataSource] = useState<string>('MEXC Spot');
  const [latestTick, setLatestTick] = useState<Candle | null>(null);
  const [ticker, setTicker] = useState<Ticker24h | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);

  // Chart visibility controls
  const [showVolume, setShowVolume] = useState(true);
  const [showIndicators, setShowIndicators] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);
  const [fitSignal, setFitSignal] = useState(0);
  const [focusTime, setFocusTime] = useState<number | null>(null);

  // Strategy & Backtest state
  const [activeTab, setActiveTab] = useState<PanelTab>('editor');
  const [backtestMode, setBacktestMode] = useState<BacktestMode>('chart');
  const [activePresetId, setActivePresetId] = useState<string>(STRATEGY_PRESETS[0].id);
  const [script, setScript] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_SCRIPT_KEY) || STRATEGY_PRESETS[0].code;
    } catch {
      return STRATEGY_PRESETS[0].code;
    }
  });
  const [appliedScript, setAppliedScript] = useState<string>(script);

  const [settings, setSettings] = useState<BacktestSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SETTINGS_KEY);
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  // Custom Date-Range Server Backtest state (e.g. 2019-01-01 to now on 1m = 4M+ candles)
  const [rangeConfig, setRangeConfig] = useState<RangeBacktestConfig>(() => ({
    interval: '1m',
    startDate: '2019-01-01',
    endDate: new Date().toISOString().slice(0, 10),
  }));
  const [isRangeRunning, setIsRangeRunning] = useState(false);
  const [rangeProgress, setRangeProgress] = useState<RangeProgress | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [rangeOutput, setRangeOutput] = useState<{
    result: BacktestResult;
    candleCount: number;
    interval: Timeframe;
    oldestTime: number;
    newestTime: number;
  } | null>(null);

  const panelSectionRef = useRef<HTMLDivElement | null>(null);
  const chartTopRef = useRef<HTMLDivElement | null>(null);
  const activeSyncRef = useRef<EventSource | null>(null);
  const rangeAbortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const copyResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SCRIPT_KEY, script);
    } catch {
      // ignore
    }
  }, [script]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PAIR_KEY, JSON.stringify(activePair));
    } catch {
      // ignore
    }
  }, [activePair]);

  // Ctrl+K / Cmd+K opens coin & smart contract search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync & fetch up to 300,000 candles for CEX pairs or on-chain OHLCV for DEX pools
  const fetchHistory = useCallback((pair: MarketPair, tf: Timeframe, limit: number) => {
    activeSyncRef.current?.close();
    activeSyncRef.current = null;

    const myGen = ++fetchGenRef.current;
    const marketQs = buildMarketQuery(pair);
    const effectiveLimit = pair.marketType === 'dex' ? Math.min(limit, 2000) : limit;

    setIsLoading(true);
    setError(null);
    setLatestTick(null);
    setSyncProgress({
      loaded: 0,
      target: effectiveLimit,
      pct: 2,
      source:
        pair.marketType === 'dex'
          ? `GeckoTerminal (${pair.chainLabel ?? pair.chainId ?? 'DEX'})`
          : limit > 3000
          ? 'Binance Vision + MEXC Live'
          : 'MEXC / Binance',
      fromCache: false,
    });

    fetch(`/api/ticker?${marketQs}`)
      .then((r) => (r.ok ? (r.json() as Promise<Ticker24h>) : null))
      .then((t) => {
        if (t && myGen === fetchGenRef.current) setTicker(t);
      })
      .catch(() => {
        // live SSE stream will update ticker
      });

    const es = new EventSource(`/api/sync-history?${marketQs}&interval=${tf}&limit=${effectiveLimit}`);
    activeSyncRef.current = es;

    es.onmessage = async (event) => {
      if (myGen !== fetchGenRef.current) {
        es.close();
        return;
      }

      try {
        const msg = JSON.parse(event.data) as {
          type: 'progress' | 'done' | 'error';
          loaded?: number;
          target?: number;
          pct?: number;
          source?: string;
          fromCache?: boolean;
          message?: string;
        };

        if (msg.type === 'progress') {
          setSyncProgress({
            loaded: msg.loaded ?? 0,
            target: msg.target ?? effectiveLimit,
            pct: msg.pct ?? 0,
            source: msg.source ?? 'Market API',
            fromCache: Boolean(msg.fromCache),
          });
        } else if (msg.type === 'done') {
          es.close();
          if (activeSyncRef.current === es) activeSyncRef.current = null;

          const binRes = await fetch(`/api/klines-bin?${marketQs}&interval=${tf}&limit=${effectiveLimit}`);
          if (myGen !== fetchGenRef.current) return;
          if (!binRes.ok) {
            throw new Error(`HTTP ${binRes.status}`);
          }
          const srcHeader = binRes.headers.get('X-Data-Source') || msg.source || 'MEXC Spot';
          const buf = await binRes.arrayBuffer();
          if (myGen !== fetchGenRef.current) return;

          const decoded = decodeBinaryCandles(buf);
          setCandles(decoded);
          setDataSource(srcHeader);
          setSyncProgress(null);
          setIsLoading(false);
        } else if (msg.type === 'error') {
          es.close();
          if (activeSyncRef.current === es) activeSyncRef.current = null;
          setError(msg.message || 'خطا در همگام‌سازی کندل‌ها');
          setSyncProgress(null);
          setIsLoading(false);
        }
      } catch (err) {
        es.close();
        if (myGen === fetchGenRef.current) {
          setError(err instanceof Error ? err.message : 'خطای ناشناخته در خواندن دیتا');
          setSyncProgress(null);
          setIsLoading(false);
        }
      }
    };

    es.onerror = () => {
      if (myGen !== fetchGenRef.current) return;
      es.close();
      if (activeSyncRef.current === es) activeSyncRef.current = null;
      setError('ارتباط با سرور همگام‌سازی قطع شد. لطفاً دوباره تلاش کنید.');
      setSyncProgress(null);
      setIsLoading(false);
    };
  }, []);

  useEffect(() => {
    fetchHistory(activePair, timeframe, historyLimit);
    return () => {
      activeSyncRef.current?.close();
    };
  }, [activePair, timeframe, historyLimit, fetchHistory]);

  // Real-time SSE stream for active CEX or DEX pair
  useEffect(() => {
    setLatestTick(null);
    const marketQs = buildMarketQuery(activePair);
    const es = new EventSource(`/api/stream?${marketQs}&interval=${timeframe}`);

    es.onopen = () => setStreamConnected(true);

    es.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: 'tick' | 'error';
          ticker?: Ticker24h;
          candles?: Candle[];
        };
        if (msg.type === 'tick') {
          setStreamConnected(true);
          if (msg.ticker) setTicker(msg.ticker);
          if (msg.candles && msg.candles.length > 0) {
            setLatestTick(msg.candles[msg.candles.length - 1]);
          }
        }
      } catch {
        // ignore malformed chunk
      }
    };

    es.onerror = () => setStreamConnected(false);

    return () => {
      es.close();
      setStreamConnected(false);
      setLatestTick(null);
    };
  }, [activePair, timeframe]);

  // Cancel any running range backtest and pending copy timer on unmount
  useEffect(() => {
    return () => {
      rangeAbortRef.current?.abort();
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handleCopyAddress = useCallback(async (field: 'base' | 'quote' | 'pair', address: string) => {
    const copied = await copyTextToClipboard(address);
    if (!copied) return;
    setCopiedField(field);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopiedField(null);
      copyResetTimerRef.current = null;
    }, 1800);
  }, []);

  // Local chart backtest (runs on chart candles for live markers + overlays)
  const chartBacktestResult = useMemo(() => {
    if (candles.length < 30) return null;
    return runPineBacktest(appliedScript, candles, settings);
  }, [appliedScript, candles, settings]);

  // On-demand Server-Side Custom Date-Range Backtest (POST /api/backtest-range with SSE streaming)
  const handleRunRangeBacktest = useCallback(async () => {
    rangeAbortRef.current?.abort();
    const controller = new AbortController();
    rangeAbortRef.current = controller;

    setAppliedScript(script);
    setBacktestMode('range');
    setIsRangeRunning(true);
    setRangeError(null);
    setRangeProgress({
      stage: 'downloading',
      completedMonths: 0,
      totalMonths: 0,
      candlesLoaded: 0,
      pct: 2,
    });

    try {
      const response = await fetch('/api/backtest-range', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          marketType: activePair.marketType,
          symbol: activePair.symbol,
          chainId: activePair.chainId,
          pairAddress: activePair.pairAddress,
          interval: rangeConfig.interval,
          startDate: rangeConfig.startDate,
          endDate: rangeConfig.endDate,
          script,
          settings,
        }),
      });

      if (!response.ok) {
        const errJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${response.status}`);
      }

      if (!response.body) {
        throw new Error('جریان پاسخ سرور در دسترس نیست.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          const msg = JSON.parse(jsonStr) as {
            type: 'progress' | 'done' | 'error';
            stage?: 'downloading' | 'running';
            completedMonths?: number;
            totalMonths?: number;
            currentMonth?: string;
            candlesLoaded?: number;
            pct?: number;
            unit?: 'month' | 'page';
            interval?: Timeframe;
            candleCount?: number;
            oldestTime?: number;
            newestTime?: number;
            result?: BacktestResult;
            message?: string;
          };

          if (msg.type === 'progress') {
            setRangeProgress({
              stage: msg.stage ?? 'downloading',
              completedMonths: msg.completedMonths,
              totalMonths: msg.totalMonths,
              currentMonth: msg.currentMonth,
              candlesLoaded: msg.candlesLoaded ?? 0,
              pct: msg.pct ?? 0,
              unit: msg.unit,
            });
          } else if (msg.type === 'done' && msg.result) {
            setRangeOutput({
              result: msg.result,
              candleCount: msg.candleCount ?? 0,
              interval: msg.interval ?? rangeConfig.interval,
              oldestTime: msg.oldestTime ?? 0,
              newestTime: msg.newestTime ?? 0,
            });
            setActiveTab('metrics');
          } else if (msg.type === 'error') {
            throw new Error(msg.message || 'خطا در اجرای بکتست بازه تاریخی');
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // user cancelled cleanly
      } else {
        setRangeError(err instanceof Error ? err.message : 'خطای ناشناخته در بکتست بازه تاریخی');
      }
    } finally {
      if (rangeAbortRef.current === controller) {
        rangeAbortRef.current = null;
      }
      setIsRangeRunning(false);
      setRangeProgress(null);
    }
  }, [activePair, rangeConfig, script, settings]);

  const handleSelectPair = useCallback((nextPair: MarketPair) => {
    rangeAbortRef.current?.abort();
    setIsRangeRunning(false);
    setRangeProgress(null);
    setRangeOutput(null);
    setRangeError(null);
    setCandles([]);
    setTicker(null);
    setLatestTick(null);
    setFocusTime(null);
    setCopiedField(null);
    if (nextPair.marketType === 'dex') {
      setHistoryLimit((prev) => (prev > 1500 ? 1500 : prev));
      // Keep DEX custom range inside the 180-day free DEX window automatically
      const minDexMs = Date.now() - 175 * 86_400_000;
      const defaultDexStart = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      setRangeConfig((prev) => {
        const parsedStart = Date.parse(`${prev.startDate}T00:00:00Z`);
        if (!Number.isFinite(parsedStart) || parsedStart < minDexMs) {
          return {
            interval: prev.interval === '1m' ? '15m' : prev.interval,
            startDate: defaultDexStart,
            endDate: today,
          };
        }
        return prev;
      });
    }
    setActivePair(nextPair);
  }, []);

  const handleCancelRangeBacktest = useCallback(() => {
    rangeAbortRef.current?.abort();
    rangeAbortRef.current = null;
    setIsRangeRunning(false);
    setRangeProgress(null);
  }, []);

  const handleRunBacktest = useCallback(() => {
    if (backtestMode === 'range') {
      void handleRunRangeBacktest();
      return;
    }
    setAppliedScript(script);
    if (activeTab === 'editor') {
      setActiveTab('metrics');
    }
  }, [backtestMode, handleRunRangeBacktest, script, activeTab]);

  const handleSelectPreset = useCallback((preset: StrategyPreset) => {
    setActivePresetId(preset.id);
    setScript(preset.code);
    setAppliedScript(preset.code);
  }, []);

  const handleNavJump = (tab: PanelTab) => {
    setActiveTab(tab);
    panelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleFocusTrade = (entryTime: number) => {
    setFocusTime(entryTime);
    chartTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Active metrics/trades shown in StrategyPanel depend on selected mode
  const activeResult = backtestMode === 'range' ? rangeOutput?.result ?? null : chartBacktestResult;
  const testedCandleCount =
    backtestMode === 'range' ? rangeOutput?.candleCount ?? 0 : candles.length;
  const testedTimeframe =
    backtestMode === 'range' ? rangeOutput?.interval ?? rangeConfig.interval : timeframe;

  const dateSpanLabel = useMemo(() => {
    if (backtestMode === 'range') {
      if (rangeOutput && rangeOutput.oldestTime > 0) {
        return `${formatShortDate(rangeOutput.oldestTime)} → ${formatShortDate(rangeOutput.newestTime)}`;
      }
      return `${rangeConfig.startDate} → ${rangeConfig.endDate}`;
    }
    if (candles.length < 2) return null;
    return `${formatShortDate(candles[0].time)} → ${formatShortDate(candles[candles.length - 1].time)}`;
  }, [backtestMode, rangeOutput, rangeConfig, candles]);

  const livePrice = latestTick?.close ?? ticker?.lastPrice ?? candles[candles.length - 1]?.close ?? null;
  const priceChangePct = ticker?.priceChangePercent ?? null;

  // Resolve both token contracts and pair contract (with live ticker fallback for previously saved pairs)
  const resolvedBaseAddress = activePair.baseAddress || ticker?.baseAddress;
  const resolvedQuoteAddress = useMemo(() => {
    if (activePair.quoteAddress) return activePair.quoteAddress;
    if (!ticker) return undefined;
    if (resolvedBaseAddress && ticker.quoteAddress && ticker.quoteAddress.toLowerCase() === resolvedBaseAddress.toLowerCase()) {
      return ticker.baseAddress;
    }
    return ticker.quoteAddress;
  }, [activePair.quoteAddress, ticker, resolvedBaseAddress]);
  const resolvedPairAddress = activePair.pairAddress || ticker?.pairAddress;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: strictly 3 zones, 1 row, whitespace-nowrap */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-5 py-3 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-xs border-b border-slate-200 dark:border-[#1E2636]">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            chartTopRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          ETHLab
        </a>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => chartTopRef.current?.scrollIntoView({ behavior: 'smooth' })}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            چارت زنده
          </button>
          <button
            type="button"
            onClick={() => setIsTrendingOpen(true)}
            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:text-amber-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Flame className="w-3.5 h-3.5" />
            دکس ترند
          </button>
          <button
            type="button"
            onClick={() => handleNavJump('editor')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            ادیتور پاین‌اسکریپت
          </button>
          <button
            type="button"
            onClick={() => {
              setBacktestMode('range');
              handleNavJump('editor');
            }}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            بازه تاریخ دستی
          </button>
          <button
            type="button"
            onClick={() => handleNavJump('metrics')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            آمار بکتست
          </button>
          <button
            type="button"
            onClick={() => handleNavJump('trades')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            لیست معاملات
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleRunBacktest}
            disabled={isRangeRunning}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            اجرای بکتست
          </button>
        </div>
      </header>

      {/* Main Terminal Content */}
      <main ref={chartTopRef} className="flex-1 flex flex-col">
        {/* Market Quote & Chart Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 bg-white dark:bg-[#111622] border-b border-slate-200 dark:border-[#1E2636]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* Active Pair Selector + Explicit Search Coin / Smart Contract Button */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] hover:border-blue-500/60 transition-colors whitespace-nowrap shrink-0"
                title="تغییر ارز یا جستجوی اسمارت کانترکت (Ctrl+K)"
              >
                <span dir="ltr" className="text-sm font-bold text-slate-900 dark:text-white">
                  {activePair.displayPair}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/15 text-blue-700 dark:text-blue-400 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                جستجوی ارز / کانترکت
              </button>

              <button
                type="button"
                onClick={() => setIsTrendingOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Flame className="w-3.5 h-3.5" />
                دکس ترند
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="whitespace-nowrap">
                {activePair.marketType === 'dex'
                  ? `${activePair.dexLabel ?? 'DEX'} · ${activePair.chainLabel ?? activePair.chainId ?? ''}`
                  : dataSource}
              </span>
              {activePair.marketType === 'dex' && resolvedBaseAddress && (
                <button
                  type="button"
                  onClick={() => void handleCopyAddress('base', resolvedBaseAddress)}
                  title={`کپی آدرس کانترکت ${activePair.baseSymbol}: ${resolvedBaseAddress}`}
                  aria-label={`کپی آدرس کانترکت ${activePair.baseSymbol}`}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    copiedField === 'base'
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="text-slate-500 dark:text-slate-400">
                    کانترکت <span dir="ltr" className="font-medium text-slate-700 dark:text-slate-200">{activePair.baseSymbol}</span>:
                  </span>
                  <span dir="ltr" className="font-mono-num">
                    {truncateAddress(resolvedBaseAddress)}
                  </span>
                  {copiedField === 'base' ? (
                    <span className="inline-flex items-center gap-0.5 font-medium">
                      <Check className="w-3 h-3" />
                      کپی شد
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              )}
              {activePair.marketType === 'dex' && resolvedQuoteAddress && (
                <button
                  type="button"
                  onClick={() => void handleCopyAddress('quote', resolvedQuoteAddress)}
                  title={`کپی آدرس کانترکت ${activePair.quoteSymbol}: ${resolvedQuoteAddress}`}
                  aria-label={`کپی آدرس کانترکت ${activePair.quoteSymbol}`}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    copiedField === 'quote'
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="text-slate-500 dark:text-slate-400">
                    کانترکت <span dir="ltr" className="font-medium text-slate-700 dark:text-slate-200">{activePair.quoteSymbol}</span>:
                  </span>
                  <span dir="ltr" className="font-mono-num">
                    {truncateAddress(resolvedQuoteAddress)}
                  </span>
                  {copiedField === 'quote' ? (
                    <span className="inline-flex items-center gap-0.5 font-medium">
                      <Check className="w-3 h-3" />
                      کپی شد
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              )}
              {activePair.marketType === 'dex' && resolvedPairAddress && (
                <button
                  type="button"
                  onClick={() => void handleCopyAddress('pair', resolvedPairAddress)}
                  title={`کپی آدرس کانترکت پیر (استخر): ${resolvedPairAddress}`}
                  aria-label="کپی آدرس کانترکت پیر"
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    copiedField === 'pair'
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="text-slate-500 dark:text-slate-400">کانترکت پیر:</span>
                  <span dir="ltr" className="font-mono-num">
                    {truncateAddress(resolvedPairAddress)}
                  </span>
                  {copiedField === 'pair' ? (
                    <span className="inline-flex items-center gap-0.5 font-medium">
                      <Check className="w-3 h-3" />
                      کپی شد
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              )}
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    streamConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {streamConnected ? 'دیتای زنده' : 'در حال اتصال'}
              </span>
            </div>

            {livePrice !== null && (
              <div className="flex items-baseline gap-3" dir="ltr">
                <span className="text-lg font-semibold font-mono-num text-slate-900 dark:text-white">
                  ${formatAssetPrice(livePrice)}
                </span>
                {priceChangePct !== null && (
                  <span
                    className={`text-xs font-mono-num font-medium ${
                      priceChangePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {priceChangePct >= 0 ? '+' : ''}
                    {priceChangePct.toFixed(2)}% (24h)
                  </span>
                )}
              </div>
            )}

            {ticker && (
              <div className="hidden 2xl:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                {activePair.marketType === 'cex' ? (
                  <>
                    <span>
                      سقف ۲۴س:{' '}
                      <strong dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-200 font-medium">
                        ${formatAssetPrice(ticker.highPrice)}
                      </strong>
                    </span>
                    <span>
                      کف ۲۴س:{' '}
                      <strong dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-200 font-medium">
                        ${formatAssetPrice(ticker.lowPrice)}
                      </strong>
                    </span>
                  </>
                ) : (
                  ticker.liquidityUsd !== undefined && (
                    <span>
                      نقدینگی استخر:{' '}
                      <strong dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-200 font-medium">
                        {formatCompactUsd(ticker.liquidityUsd)}
                      </strong>
                    </span>
                  )
                )}
                <span>
                  حجم ۲۴س:{' '}
                  <strong dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-200 font-medium">
                    {formatCompactUsd(ticker.quoteVolume)}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              dir="ltr"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]"
            >
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`px-2 py-1 text-xs font-mono-num font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === tf.id
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {activePair.marketType === 'cex' && (
              <div
                dir="ltr"
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]"
                title="عمق تاریخچه کندل‌های چارت"
              >
                {HISTORY_DEPTHS.map((depth) => (
                  <button
                    key={depth.value}
                    type="button"
                    onClick={() => setHistoryLimit(depth.value)}
                    className={`px-2 py-1 text-xs font-mono-num font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      historyLimit === depth.value
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {depth.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowVolume((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  showVolume
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                    : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                حجم
              </button>

              <button
                type="button"
                onClick={() => setShowIndicators((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  showIndicators
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                    : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                اندیکاتور
              </button>

              <button
                type="button"
                onClick={() => setShowMarkers((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  showMarkers
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                    : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                سیگنال‌ها
              </button>

              <button
                type="button"
                onClick={() => setFitSignal((n) => n + 1)}
                title="تنظیم خودکار نمای چارت"
                aria-label="تنظیم خودکار نمای چارت"
                className="p-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                title={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
                aria-label={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
                className="p-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Primary Focal Anchor: Live TradingView Candlestick Chart */}
        <EthChart
          pairLabel={activePair.displayPair}
          candles={candles}
          latestTick={latestTick}
          plots={chartBacktestResult?.plots ?? []}
          markers={chartBacktestResult?.markers ?? []}
          showVolume={showVolume}
          showIndicators={showIndicators}
          showMarkers={showMarkers}
          isDark={isDark}
          isLoading={isLoading}
          syncProgress={syncProgress}
          error={error}
          fitSignal={fitSignal}
          focusTime={focusTime}
          onRetry={() => fetchHistory(activePair, timeframe, historyLimit)}
        />

        {/* Dockable Strategy Editor, Custom Date Range Backtester, Statistics & Trade Log */}
        <div ref={panelSectionRef}>
          <StrategyPanel
            activePair={activePair}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            backtestMode={backtestMode}
            onBacktestModeChange={setBacktestMode}
            rangeConfig={rangeConfig}
            onRangeConfigChange={setRangeConfig}
            isRangeRunning={isRangeRunning}
            rangeProgress={rangeProgress}
            rangeError={rangeError}
            onRunRangeBacktest={() => void handleRunRangeBacktest()}
            onCancelRangeBacktest={handleCancelRangeBacktest}
            script={script}
            onScriptChange={setScript}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            settings={settings}
            onSettingsChange={setSettings}
            result={activeResult}
            onRunBacktest={handleRunBacktest}
            onFocusTrade={handleFocusTrade}
            testedCandleCount={testedCandleCount}
            testedTimeframe={testedTimeframe}
            dateSpanLabel={dateSpanLabel}
            isDark={isDark}
          />
        </div>
      </main>

      {/* Coin, Pair & Smart Contract Search Modal */}
      <SymbolSearchModal
        isOpen={isSearchOpen}
        activePair={activePair}
        onClose={() => setIsSearchOpen(false)}
        onSelectPair={handleSelectPair}
      />

      {/* Full-Screen DEX Trending Screener (Per Network, 1d–30d Timeframe) */}
      <DexTrendingModal
        isOpen={isTrendingOpen}
        activePair={activePair}
        onClose={() => setIsTrendingOpen(false)}
        onSelectPair={handleSelectPair}
        onOpenSearch={() => setIsSearchOpen(true)}
      />
    </div>
  );
}
