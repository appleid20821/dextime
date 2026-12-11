import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  Pause,
  Play,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { MarketPair } from '../types/market';
import {
  formatAssetPrice,
  formatCompactUsd,
  formatFeeTierPct,
  formatFeeUsd,
  formatIsoDate,
  formatPoolAgeFa,
  truncateAddress,
} from '../lib/format';

interface SearchPagination {
  hasMore: boolean;
  nextCursor: string | null;
  network: string;
  tokenAddress?: string;
}

interface SearchResponse {
  query: string;
  normalizedQuery?: string;
  isContractQuery: boolean;
  cexCount: number;
  dexCount: number;
  forexCount?: number;
  updatedAt?: number;
  pagination?: SearchPagination | null;
  pairs: MarketPair[];
}

interface LoadMoreResponse {
  dexCount: number;
  updatedAt?: number;
  pagination?: SearchPagination | null;
  pairs: MarketPair[];
}

interface SymbolSearchModalProps {
  isOpen: boolean;
  activePair: MarketPair;
  onClose: () => void;
  onSelectPair: (pair: MarketPair) => void;
}

type MarketFilter = 'all' | 'dex' | 'cex' | 'forex';
type SortField =
  | 'default'
  | 'priceUsd'
  | 'priceChange24h'
  | 'liquidityUsd'
  | 'volume24hUsd'
  | 'volume5mUsd'
  | 'feeTierPct'
  | 'fees5mUsd'
  | 'feeChange10mPct'
  | 'feeChange30mPct'
  | 'feeChange1hPct'
  | 'pairCreatedAt';
type SortDirection = 'desc' | 'asc';

const AUTO_REFRESH_SECONDS = 60;

const SORT_LABELS: Record<SortField, string> = {
  default: 'پیش‌فرض (محبوبیت و نقدینگی)',
  priceUsd: 'قیمت',
  priceChange24h: 'تغییر ۲۴ ساعته',
  liquidityUsd: 'نقدینگی استخر',
  volume24hUsd: 'حجم ۲۴ ساعته (Volume)',
  volume5mUsd: 'حجم ۵ دقیقه قبل',
  feeTierPct: 'فی تایر (Fee Tier)',
  fees5mUsd: 'فی ۵ دقیقه قبل',
  feeChange10mPct: 'تغییر فی ۱۰ دقیقه گذشته',
  feeChange30mPct: 'تغییر فی ۳۰ دقیقه گذشته',
  feeChange1hPct: 'تغییر فی ۱ ساعت گذشته',
  pairCreatedAt: 'زمان ساخت استخر',
};

const NETWORK_SHORTCUTS: { id: string; label: string; query: string }[] = [
  { id: 'ethereum', label: 'Ethereum', query: 'ethereum' },
  { id: 'base', label: 'Base (بیس)', query: 'base' },
  { id: 'robinhood', label: 'Robinhood (رابینهود)', query: 'robinhood' },
  { id: 'elysium', label: 'Elysium (الیسیوم)', query: 'elysium' },
  { id: 'solana', label: 'Solana', query: 'solana' },
  { id: 'bsc', label: 'BNB Chain', query: 'bsc' },
  { id: 'arbitrum', label: 'Arbitrum', query: 'arbitrum' },
  { id: 'polygon', label: 'Polygon', query: 'polygon' },
  { id: 'optimism', label: 'Optimism', query: 'optimism' },
  { id: 'avalanche', label: 'Avalanche', query: 'avalanche' },
];

const QUICK_EXAMPLES: { label: string; query: string }[] = [
  { label: 'XAU/USD (طلا)', query: 'XAUUSD' },
  { label: 'EUR/USD', query: 'EURUSD' },
  { label: 'GBP/USD', query: 'GBPUSD' },
  { label: 'ETH (اتریوم)', query: 'ETH' },
  { label: 'SOL (سولانا)', query: 'SOL' },
  { label: 'PEPE', query: 'PEPE' },
];

function getNumericSortValue(pair: MarketPair, field: SortField): number | null {
  switch (field) {
    case 'priceUsd':
      return typeof pair.priceUsd === 'number' && Number.isFinite(pair.priceUsd) ? pair.priceUsd : null;
    case 'priceChange24h':
      return typeof pair.priceChange24h === 'number' && Number.isFinite(pair.priceChange24h)
        ? pair.priceChange24h
        : null;
    case 'liquidityUsd':
      return pair.marketType === 'dex' && typeof pair.liquidityUsd === 'number' && Number.isFinite(pair.liquidityUsd)
        ? pair.liquidityUsd
        : null;
    case 'volume24hUsd':
      return typeof pair.volume24hUsd === 'number' && Number.isFinite(pair.volume24hUsd)
        ? pair.volume24hUsd
        : null;
    case 'volume5mUsd':
      return pair.marketType === 'dex' && typeof pair.volume5mUsd === 'number' && Number.isFinite(pair.volume5mUsd)
        ? pair.volume5mUsd
        : null;
    case 'feeTierPct':
      return pair.marketType === 'dex' && typeof pair.feeTierPct === 'number' && Number.isFinite(pair.feeTierPct)
        ? pair.feeTierPct
        : null;
    case 'fees5mUsd':
      return pair.marketType === 'dex' && typeof pair.fees5mUsd === 'number' && Number.isFinite(pair.fees5mUsd)
        ? pair.fees5mUsd
        : null;
    case 'feeChange10mPct':
      return pair.marketType === 'dex' &&
        typeof pair.feeChange10mPct === 'number' &&
        Number.isFinite(pair.feeChange10mPct)
        ? pair.feeChange10mPct
        : null;
    case 'feeChange30mPct':
      return pair.marketType === 'dex' &&
        typeof pair.feeChange30mPct === 'number' &&
        Number.isFinite(pair.feeChange30mPct)
        ? pair.feeChange30mPct
        : null;
    case 'feeChange1hPct':
      return pair.marketType === 'dex' &&
        typeof pair.feeChange1hPct === 'number' &&
        Number.isFinite(pair.feeChange1hPct)
        ? pair.feeChange1hPct
        : null;
    case 'pairCreatedAt':
      return pair.marketType === 'dex' && typeof pair.pairCreatedAt === 'number' && pair.pairCreatedAt > 0
        ? pair.pairCreatedAt
        : null;
    default:
      return null;
  }
}

function formatFeeChangePct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  if (pct >= 999) return '>+999%';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function feeChangeColorClass(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return 'text-slate-400 dark:text-slate-500';
  }
  if (pct > 0) return 'font-semibold text-emerald-600 dark:text-emerald-400';
  if (pct < 0) return 'font-semibold text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

function formatClockTime(ts: number | null): string {
  if (!ts) return '--:--:--';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function SymbolSearchModal({
  isOpen,
  activePair,
  onClose,
  onSelectPair,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [filter, setFilter] = useState<MarketFilter>('all');
  const [chainFilter, setChainFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('default');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [results, setResults] = useState<MarketPair[]>([]);
  const [isContractQuery, setIsContractQuery] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [pagination, setPagination] = useState<SearchPagination | null>(null);
  const [visibleCount, setVisibleCount] = useState(200);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_REFRESH_SECONDS);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const submittedQueryRef = useRef('');

  const runSearch = useCallback(
    async (q: string, options?: { silent?: boolean; fresh?: boolean }) => {
      const silent = Boolean(options?.silent);
      const fresh = Boolean(options?.fresh);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const trimmed = q.trim();
      submittedQueryRef.current = trimmed;
      setSubmittedQuery(trimmed);

      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
        setError(null);
        setChainFilter('all');
        setPagination(null);
      }

      try {
        const params = new URLSearchParams({ q: trimmed });
        if (fresh) params.set('fresh', '1');
        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || `HTTP ${res.status}`);
        }
        const data = (await res.json()) as SearchResponse;
        const list = Array.isArray(data.pairs) ? data.pairs : [];

        if (silent) {
          // Update refreshed rows in-place while preserving extra paginated pools loaded by the user
          setResults((prev) => {
            if (prev.length <= list.length) return list;
            const freshById = new Map<string, MarketPair>();
            for (const item of list) freshById.set(item.id.toLowerCase(), item);
            const merged = [...list];
            for (const oldItem of prev) {
              if (!freshById.has(oldItem.id.toLowerCase())) {
                merged.push(oldItem);
              }
            }
            return merged;
          });
        } else {
          setResults(list);
          setPagination(data.pagination ?? null);
        }

        setIsContractQuery(Boolean(data.isContractQuery));
        setLastUpdatedAt(typeof data.updatedAt === 'number' ? data.updatedAt : Date.now());
        setSecondsLeft(AUTO_REFRESH_SECONDS);
        setError(null);

        if (!silent) {
          const forexCnt = data.forexCount ?? list.filter((p) => p.marketType === 'forex').length;
          if ((data.isContractQuery || (data.cexCount === 0 && forexCnt === 0)) && data.dexCount > 0) {
            setFilter('dex');
          } else if (trimmed && forexCnt > 0 && data.cexCount === 0 && data.dexCount === 0) {
            setFilter('forex');
          } else if (trimmed) {
            setFilter('all');
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Preserve existing rows during background auto-refresh failures
        if (!silent) {
          setError(err instanceof Error ? err.message : 'خطا در دریافت لیست جفت‌ارزها');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  const handleLoadMore = useCallback(async () => {
    if (!pagination?.hasMore || !pagination.nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const params = new URLSearchParams({
        network: pagination.network,
        cursor: pagination.nextCursor,
      });
      if (pagination.tokenAddress) {
        params.set('tokenAddress', pagination.tokenAddress);
      }
      const res = await fetch(`/api/search/more?${params.toString()}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as LoadMoreResponse;
      const incoming = Array.isArray(data.pairs) ? data.pairs : [];
      if (incoming.length > 0) {
        setResults((prev) => {
          const seen = new Set(prev.map((p) => p.id.toLowerCase()));
          const additions = incoming.filter((p) => !seen.has(p.id.toLowerCase()));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }
      setPagination(data.pagination ?? null);
      if (typeof data.updatedAt === 'number') {
        setLastUpdatedAt(data.updatedAt);
      }
    } catch {
      // keep currently loaded rows intact
    } finally {
      setIsLoadingMore(false);
    }
  }, [pagination, isLoadingMore]);

  // Load initial data, focus search input & lock background scroll when full-screen screener opens
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    setSecondsLeft(AUTO_REFRESH_SECONDS);
    void runSearch(query);
    const t = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);

    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // 1-minute silent auto-refresh countdown while the full-screen screener is open
  useEffect(() => {
    if (!isOpen || !autoRefreshEnabled) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void runSearch(submittedQueryRef.current, { silent: true, fresh: true });
          return AUTO_REFRESH_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, autoRefreshEnabled, runSearch]);

  // Escape key closes full-screen screener
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Reset progressive render window & scroll to top when user changes filter/chain/sort/search
  useEffect(() => {
    setVisibleCount(200);
    if (tableScrollRef.current) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, [submittedQuery, filter, chainFilter, sortField, sortDir]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const cexCount = useMemo(() => results.filter((p) => p.marketType === 'cex').length, [results]);
  const dexCount = useMemo(() => results.filter((p) => p.marketType === 'dex').length, [results]);
  const forexCount = useMemo(() => results.filter((p) => p.marketType === 'forex').length, [results]);

  // Available blockchains in current DEX results
  const availableChains = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const p of results) {
      if (p.marketType !== 'dex' || !p.chainId) continue;
      const existing = map.get(p.chainId);
      if (existing) existing.count++;
      else map.set(p.chainId, { id: p.chainId, label: p.chainLabel ?? p.chainId, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [results]);

  const handleHeaderSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const displayedRows = useMemo(() => {
    let list = results;
    if (filter !== 'all') {
      list = list.filter((p) => p.marketType === filter);
    }
    if (chainFilter !== 'all') {
      list = list.filter((p) => p.marketType === 'dex' && p.chainId === chainFilter);
    }

    if (sortField === 'default') return list;

    return [...list].sort((a, b) => {
      const va = getNumericSortValue(a, sortField);
      const vb = getNumericSortValue(b, sortField);
      // Always sink missing / null values to the bottom in both asc and desc
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return sortDir === 'desc' ? vb - va : va - vb;
    });
  }, [results, filter, chainFilter, sortField, sortDir]);

  const showDexColumns = filter === 'dex' || (filter === 'all' && dexCount > 0);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
    );
  };

  const sortHeaderClass = (field: SortField) =>
    `inline-flex items-center gap-1 font-medium transition-colors whitespace-nowrap select-none cursor-pointer ${
      sortField === field
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
    }`;

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="جستجو و اسکرینر تمام‌صفحه ارز، جفت‌ارز و اسمارت کانترکت"
    >
      {/* Top Screener Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-white dark:bg-[#111622] border-b border-slate-200 dark:border-[#1E2636] shrink-0">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white whitespace-nowrap">
            اسکرینر و جستجوی تمام‌صفحه بازار
          </h2>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            جفت‌ارز فعال:{' '}
            <strong dir="ltr" className="font-mono-num text-slate-800 dark:text-slate-200">
              {activePair.displayPair}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Last Updated Timestamp */}
          <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            آخرین بروزرسانی:{' '}
            <span dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-300">
              {formatClockTime(lastUpdatedAt)}
            </span>
          </span>

          {/* 1-Minute Auto-Refresh Countdown & Pause/Resume Toggle */}
          <button
            type="button"
            onClick={() => {
              setAutoRefreshEnabled((prev) => {
                const next = !prev;
                if (next) setSecondsLeft(AUTO_REFRESH_SECONDS);
                return next;
              });
            }}
            title={autoRefreshEnabled ? 'توقف بروزرسانی خودکار هر ۱ دقیقه' : 'فعال‌سازی بروزرسانی خودکار هر ۱ دقیقه'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              autoRefreshEnabled
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {autoRefreshEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>
              {autoRefreshEnabled ? (
                <>
                  بروزرسانی خودکار{' '}
                  <span dir="ltr" className="font-mono-num">
                    {secondsLeft}s
                  </span>
                </>
              ) : (
                'خودکار متوقف'
              )}
            </span>
          </button>

          {/* Manual Instant Refresh */}
          <button
            type="button"
            onClick={() => void runSearch(submittedQueryRef.current, { silent: results.length > 0, fresh: true })}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || isLoading ? 'animate-spin' : ''}`} />
            بروزرسانی
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <X className="w-4 h-4" />
            بستن (Esc)
          </button>
        </div>
      </div>

      {/* Full-Width Search Bar & Quick Shortcuts */}
      <form
        onSubmit={handleSubmit}
        className="px-5 py-4 bg-white/80 dark:bg-[#0E1420] border-b border-slate-200 dark:border-[#1E2636] space-y-3 shrink-0"
      >
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="نام ارز، فارکس و طلا (مثلاً EURUSD، XAUUSD، طلا، اتریوم، SOL، Base) یا آدرس اسمارت کانترکت..."
              className="w-full pr-10 pl-10 py-2.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0B0F17] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  void runSearch('');
                  inputRef.current?.focus();
                }}
                aria-label="پاک کردن جستجو"
                className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="w-4 h-4" />
            جستجو
          </button>
        </div>

        {/* Filter, Chain Selector, Quick Examples & Sort Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Market Scope Tabs */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]">
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setChainFilter('all');
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                همه ({results.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('dex')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'dex'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                دکس DEX ({dexCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilter('cex');
                  setChainFilter('all');
                  if (
                    sortField === 'liquidityUsd' ||
                    sortField === 'volume5mUsd' ||
                    sortField === 'feeTierPct' ||
                    sortField === 'fees5mUsd' ||
                    sortField === 'feeChange10mPct' ||
                    sortField === 'feeChange30mPct' ||
                    sortField === 'feeChange1hPct' ||
                    sortField === 'pairCreatedAt'
                  ) {
                    setSortField('volume24hUsd');
                  }
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'cex'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                صرافی CEX ({cexCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilter('forex');
                  setChainFilter('all');
                  if (
                    sortField === 'liquidityUsd' ||
                    sortField === 'volume5mUsd' ||
                    sortField === 'feeTierPct' ||
                    sortField === 'fees5mUsd' ||
                    sortField === 'feeChange10mPct' ||
                    sortField === 'feeChange30mPct' ||
                    sortField === 'feeChange1hPct' ||
                    sortField === 'pairCreatedAt'
                  ) {
                    setSortField('default');
                  }
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'forex'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                فارکس و طلا ({forexCount})
              </button>
            </div>

            {/* Quick Examples */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">نمونه:</span>
              {QUICK_EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setQuery(ex.query);
                    void runSearch(ex.query);
                  }}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          {/* Explicit Sort Selector + Direction Toggle */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
              <span>مرتب‌سازی:</span>
              <select
                value={sortField}
                onChange={(e) => {
                  const next = e.target.value as SortField;
                  setSortField(next);
                  if (next !== 'default') setSortDir('desc');
                }}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-blue-500"
              >
                <option value="default">{SORT_LABELS.default}</option>
                <option value="volume24hUsd">{SORT_LABELS.volume24hUsd}</option>
                <option value="volume5mUsd">{SORT_LABELS.volume5mUsd}</option>
                <option value="fees5mUsd">{SORT_LABELS.fees5mUsd}</option>
                <option value="feeChange10mPct">{SORT_LABELS.feeChange10mPct}</option>
                <option value="feeChange30mPct">{SORT_LABELS.feeChange30mPct}</option>
                <option value="feeChange1hPct">{SORT_LABELS.feeChange1hPct}</option>
                <option value="feeTierPct">{SORT_LABELS.feeTierPct}</option>
                <option value="pairCreatedAt">{SORT_LABELS.pairCreatedAt}</option>
                <option value="liquidityUsd">{SORT_LABELS.liquidityUsd}</option>
                <option value="priceChange24h">{SORT_LABELS.priceChange24h}</option>
                <option value="priceUsd">{SORT_LABELS.priceUsd}</option>
              </select>
            </label>

            {sortField !== 'default' && (
              <button
                type="button"
                onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400 text-xs font-medium hover:bg-blue-500/15 transition-colors whitespace-nowrap"
              >
                {sortDir === 'desc' ? (
                  <>
                    <ArrowDown className="w-3.5 h-3.5" />
                    {sortField === 'pairCreatedAt' ? 'جدیدترین به قدیمی‌ترین' : 'زیاد به کم'}
                  </>
                ) : (
                  <>
                    <ArrowUp className="w-3.5 h-3.5" />
                    {sortField === 'pairCreatedAt' ? 'قدیمی‌ترین به جدیدترین' : 'کم به زیاد'}
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Always-Visible Blockchain Networks Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-[#1E2636] text-[11px]">
          <span className="text-slate-500 dark:text-slate-400 ml-1">شبکه‌ها:</span>
          {NETWORK_SHORTCUTS.map((net) => {
            const isActiveNet = submittedQuery.trim().toLowerCase() === net.query;
            return (
              <button
                key={net.id}
                type="button"
                onClick={() => {
                  setQuery(net.query);
                  setFilter('dex');
                  void runSearch(net.query);
                }}
                className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                  isActiveNet
                    ? 'border-blue-500/60 bg-blue-600 text-white font-medium'
                    : 'border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {net.label}
              </button>
            );
          })}
        </div>

        {/* Dynamic Blockchain Filter Strip for DEX results */}
        {availableChains.length > 1 && filter !== 'cex' && filter !== 'forex' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-[#1E2636] text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 ml-1">فیلتر شبکه DEX:</span>
            <button
              type="button"
              onClick={() => setChainFilter('all')}
              className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                chainFilter === 'all'
                  ? 'border-blue-500/50 bg-blue-500/10 text-blue-700 dark:text-blue-400 font-medium'
                  : 'border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              همه شبکه‌ها ({dexCount})
            </button>
            {availableChains.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setChainFilter(ch.id);
                  if (filter === 'all') setFilter('dex');
                }}
                className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                  chainFilter === ch.id
                    ? 'border-blue-500/50 bg-blue-500/10 text-blue-700 dark:text-blue-400 font-medium'
                    : 'border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#111622] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ch.label} ({ch.count})
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Status Caption Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 text-[11px] text-slate-500 dark:text-slate-400 bg-white dark:bg-[#111622] border-b border-slate-200 dark:border-[#1E2636] shrink-0">
        <span>
          {submittedQuery
            ? isContractQuery
              ? `نمایش ${displayedRows.length} جفت‌ارز برای اسمارت کانترکت جستجوشده`
              : `نمایش ${displayedRows.length} جفت‌ارز برای «${submittedQuery}»`
            : `ارزهای پرمعامله CEX، جفت‌ارزهای فارکس و طلا و استخرهای ترند DEX (${displayedRows.length} مورد)`}
        </span>
        <span>روی عنوان هر ستون کلیک کنید تا از زیاد به کم یا کم به زیاد مرتب شود · روی هر ردیف کلیک کنید تا چارت باز شود</span>
      </div>

      {/* Full-Height Scrollable High-Density Screener Table */}
      <div
        ref={tableScrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (visibleCount < displayedRows.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 400) {
            setVisibleCount((prev) => Math.min(displayedRows.length, prev + 200));
          }
        }}
        className="flex-1 overflow-auto bg-white dark:bg-[#0D121D]"
      >
        {isLoading ? (
          <div className="divide-y divide-slate-200/70 dark:divide-[#1E2636]">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="grid grid-cols-12 gap-4 items-center px-5 py-3.5 animate-pulse">
                <div className="col-span-4 space-y-1.5">
                  <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-[#1E2636]" />
                  <div className="h-2.5 w-60 rounded bg-slate-100 dark:bg-[#161D2C]" />
                </div>
                <div className="col-span-2 h-3.5 w-20 rounded bg-slate-200 dark:bg-[#1E2636]" />
                <div className="col-span-2 h-3.5 w-20 rounded bg-slate-200 dark:bg-[#1E2636]" />
                <div className="col-span-2 h-3.5 w-20 rounded bg-slate-200 dark:bg-[#1E2636]" />
                <div className="col-span-2 h-3.5 w-24 rounded bg-slate-200 dark:bg-[#1E2636]" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="py-20 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
              خطا در جستجوی بازار
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{error}</p>
            <button
              type="button"
              onClick={() => void runSearch(query)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تلاش مجدد
            </button>
          </div>
        ) : displayedRows.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              جفت‌ارزی با این فیلتر پیدا نشد
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              نام ارز (مثلاً PEPE یا SOL)، جفت‌ارز یا آدرس کامل اسمارت کانترکت را تایپ کرده و «جستجو» را بزنید.
            </p>
          </div>
        ) : (
          <table className={`w-full text-xs text-right border-collapse ${showDexColumns ? 'min-w-[1240px]' : 'min-w-[780px]'}`}>
            <thead className="sticky top-0 z-10 bg-slate-100/95 dark:bg-[#111622]/95 backdrop-blur-xs border-b border-slate-200 dark:border-[#1E2636]">
              <tr>
                <th className="py-3 px-4 font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  جفت‌ارز / استخر
                </th>
                <th className="py-3 px-3 text-left whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('priceUsd')}
                    className={sortHeaderClass('priceUsd')}
                  >
                    قیمت
                    {renderSortIcon('priceUsd')}
                  </button>
                </th>
                <th className="py-3 px-3 text-left whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('priceChange24h')}
                    className={sortHeaderClass('priceChange24h')}
                  >
                    تغییر ۲۴س
                    {renderSortIcon('priceChange24h')}
                  </button>
                </th>
                <th className="py-3 px-3 text-left whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('volume24hUsd')}
                    className={sortHeaderClass('volume24hUsd')}
                  >
                    حجم ۲۴س
                    {renderSortIcon('volume24hUsd')}
                  </button>
                </th>
                {showDexColumns && (
                  <>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('liquidityUsd')}
                        className={sortHeaderClass('liquidityUsd')}
                      >
                        نقدینگی
                        {renderSortIcon('liquidityUsd')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('volume5mUsd')}
                        className={sortHeaderClass('volume5mUsd')}
                      >
                        حجم ۵دقیقه
                        {renderSortIcon('volume5mUsd')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('feeTierPct')}
                        className={sortHeaderClass('feeTierPct')}
                      >
                        فی تایر
                        {renderSortIcon('feeTierPct')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('fees5mUsd')}
                        className={sortHeaderClass('fees5mUsd')}
                      >
                        فی ۵ دقیقه
                        {renderSortIcon('fees5mUsd')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('feeChange10mPct')}
                        className={sortHeaderClass('feeChange10mPct')}
                        title="درصد تغییر نرخ فی استخر نسبت به ۱۰ دقیقه قبل"
                      >
                        تغییر فی ۱۰دقیقه
                        {renderSortIcon('feeChange10mPct')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('feeChange30mPct')}
                        className={sortHeaderClass('feeChange30mPct')}
                        title="درصد تغییر فی ۳۰ دقیقه اخیر نسبت به ۳۰ دقیقه قبل‌تر"
                      >
                        تغییر فی ۳۰دقیقه
                        {renderSortIcon('feeChange30mPct')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('feeChange1hPct')}
                        className={sortHeaderClass('feeChange1hPct')}
                        title="درصد تغییر فی ۱ ساعت اخیر نسبت به میانگین ساعتی ۵ ساعت قبل‌تر"
                      >
                        تغییر فی ۱ساعت
                        {renderSortIcon('feeChange1hPct')}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('pairCreatedAt')}
                        className={sortHeaderClass('pairCreatedAt')}
                      >
                        ساخت استخر
                        {renderSortIcon('pairCreatedAt')}
                      </button>
                    </th>
                  </>
                )}
                <th className="py-3 px-4 text-left font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  انتخاب
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2636]">
              {displayedRows.slice(0, visibleCount).map((pair) => {
                const isSelected = pair.id === activePair.id;
                const isDex = pair.marketType === 'dex';
                const isForex = pair.marketType === 'forex';
                const isMetal = isForex && pair.forexCategory === 'metal';
                const venueLabel = isDex
                  ? `${pair.dexLabel ?? 'DEX'} · ${pair.chainLabel ?? pair.chainId ?? ''}`
                  : isForex
                  ? pair.forexSource || (isMetal ? 'COMEX · Forex' : 'Forex · Spot')
                  : pair.cexSources?.includes('binance') && pair.cexSources?.includes('mexc')
                  ? 'Binance · MEXC Spot'
                  : pair.cexSources?.includes('binance')
                  ? 'Binance Spot'
                  : 'MEXC Spot';

                return (
                  <tr
                    key={pair.id}
                    onClick={() => {
                      onSelectPair(pair);
                      onClose();
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-500/8 dark:bg-blue-500/12'
                        : 'hover:bg-slate-50 dark:hover:bg-[#141B29]'
                    }`}
                  >
                    {/* Pair / Pool Metadata */}
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          dir="ltr"
                          className="text-sm font-semibold font-mono-num text-slate-900 dark:text-white whitespace-nowrap"
                        >
                          {pair.displayPair}
                        </span>
                        {pair.baseName && pair.baseName.toLowerCase() !== pair.baseSymbol.toLowerCase() && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                              {pair.baseName}
                            </span>
                          </>
                        )}
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                            <Check className="w-3.5 h-3.5" />
                            فعال
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <span
                          className={
                            isDex
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : isMetal
                              ? 'text-amber-600 dark:text-amber-300 font-medium'
                              : isForex
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-blue-600 dark:text-blue-400 font-medium'
                          }
                        >
                          {isDex ? 'DEX' : isMetal ? 'GOLD/METAL' : isForex ? 'FOREX' : 'CEX'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{venueLabel}</span>
                        {isDex && pair.pairAddress && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-mono-num text-slate-400 dark:text-slate-500">
                              {truncateAddress(pair.pairAddress)}
                            </span>
                          </>
                        )}
                      </div>
                    </td>

                    {/* Price */}
                    <td className="py-3 px-3 text-left font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap" dir="ltr">
                      {pair.priceUsd !== undefined
                        ? isForex && !isMetal
                          ? formatAssetPrice(pair.priceUsd, pair.priceDecimals)
                          : `$${formatAssetPrice(pair.priceUsd, pair.priceDecimals)}`
                        : '—'}
                    </td>

                    {/* 24h Change (+ 5m sub-change) */}
                    <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                      {pair.priceChange24h !== undefined ? (
                        <div
                          className={`font-medium ${
                            pair.priceChange24h >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {pair.priceChange24h >= 0 ? '+' : ''}
                          {pair.priceChange24h.toFixed(2)}%
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {isDex && pair.priceChange5m !== undefined && (
                        <div
                          className={`text-[10px] ${
                            pair.priceChange5m >= 0
                              ? 'text-emerald-600/80 dark:text-emerald-400/80'
                              : 'text-rose-600/80 dark:text-rose-400/80'
                          }`}
                        >
                          5m: {pair.priceChange5m >= 0 ? '+' : ''}
                          {pair.priceChange5m.toFixed(2)}%
                        </div>
                      )}
                    </td>

                    {/* 24h Volume */}
                    <td className="py-3 px-3 text-left font-mono-num text-slate-800 dark:text-slate-200 whitespace-nowrap" dir="ltr">
                      {formatCompactUsd(pair.volume24hUsd ?? 0)}
                    </td>

                    {/* DEX Screener Columns */}
                    {showDexColumns && (
                      <>
                        {/* Liquidity */}
                        <td className="py-3 px-3 text-left font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap" dir="ltr">
                          {isDex ? formatCompactUsd(pair.liquidityUsd ?? 0) : '—'}
                        </td>

                        {/* 5m Volume + 5m Txns */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <>
                              <div className={pair.volume5mUsd !== undefined ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}>
                                {pair.volume5mUsd !== undefined ? formatFeeUsd(pair.volume5mUsd) : '—'}
                              </div>
                              {pair.txns5m !== undefined && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {pair.txns5m} txns
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* Fee Tier */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <span
                              className={
                                pair.feeTierPct !== null && pair.feeTierPct !== undefined
                                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 dark:text-slate-500'
                              }
                            >
                              {formatFeeTierPct(pair.feeTierPct)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* 5m Fees Generated (+ 24h fees subtext) */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <>
                              <div
                                className={
                                  pair.fees5mUsd && pair.fees5mUsd > 0
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }
                              >
                                {formatFeeUsd(pair.fees5mUsd)}
                              </div>
                              {pair.fees24hUsd !== null && pair.fees24hUsd !== undefined && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  24h: {formatFeeUsd(pair.fees24hUsd)}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* 10m Fee Change */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <span className={feeChangeColorClass(pair.feeChange10mPct)}>
                              {formatFeeChangePct(pair.feeChange10mPct)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* 30m Fee Change (+ 30m dollar fees subtext) */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <>
                              <div className={feeChangeColorClass(pair.feeChange30mPct)}>
                                {formatFeeChangePct(pair.feeChange30mPct)}
                              </div>
                              {pair.fees30mUsd !== null && pair.fees30mUsd !== undefined && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  30m: {formatFeeUsd(pair.fees30mUsd)}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* 1h Fee Change (+ 1h dollar fees subtext) */}
                        <td className="py-3 px-3 text-left font-mono-num whitespace-nowrap" dir="ltr">
                          {isDex ? (
                            <>
                              <div className={feeChangeColorClass(pair.feeChange1hPct)}>
                                {formatFeeChangePct(pair.feeChange1hPct)}
                              </div>
                              {pair.fees1hUsd !== null && pair.fees1hUsd !== undefined && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  1h: {formatFeeUsd(pair.fees1hUsd)}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* Pool Created Age + Date */}
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {isDex ? (
                            <>
                              <div className="text-slate-800 dark:text-slate-200 font-medium">
                                {formatPoolAgeFa(pair.pairCreatedAt)}
                              </div>
                              {pair.pairCreatedAt && (
                                <div dir="ltr" className="text-[10px] font-mono-num text-slate-400 dark:text-slate-500 text-right">
                                  {formatIsoDate(pair.pairCreatedAt)}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </>
                    )}

                    {/* Select Action */}
                    <td className="py-3 px-4 text-left whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                        چارت
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* Progressive Render & Server Load-More Bar */}
        {!isLoading && !error && visibleCount < displayedRows.length && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-slate-50/80 dark:bg-[#111622]/80 border-t border-slate-200 dark:border-[#1E2636]">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              نمایش{' '}
              <strong dir="ltr" className="font-mono-num text-slate-900 dark:text-white">
                {visibleCount}
              </strong>{' '}
              از{' '}
              <strong dir="ltr" className="font-mono-num text-slate-900 dark:text-white">
                {displayedRows.length}
              </strong>{' '}
              مورد مرتب‌شده (با اسکرول به‌صورت خودکار ادامه باز می‌شود)
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount(displayedRows.length)}
              className="px-4 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#0B0F17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/50 transition-colors whitespace-nowrap"
            >
              نمایش یکجای همه {displayedRows.length} ردیف
            </button>
          </div>
        )}

        {/* Cursor-Paginated Load More Bar for Browsing Beyond 1,000 DEX Pools */}
        {!isLoading && !error && pagination?.hasMore && filter !== 'cex' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 bg-slate-50 dark:bg-[#111622] border-t border-slate-200 dark:border-[#1E2636]">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              تا این لحظه{' '}
              <strong dir="ltr" className="font-mono-num text-slate-900 dark:text-white">
                {dexCount}
              </strong>{' '}
              استخر دکس بارگذاری شده است · استخرهای بیشتری روی شبکه وجود دارد
            </span>
            <button
              type="button"
              onClick={() => void handleLoadMore()}
              disabled={isLoadingMore}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMore ? 'animate-spin' : ''}`} />
              {isLoadingMore ? 'در حال دریافت ۱۰۰ استخر بعدی...' : 'بارگذاری ۱۰۰ استخر بیشتر'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
