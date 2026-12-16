import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BellRing,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Copy,
  Droplets,
  Flame,
  KeyRound,
  Layers,
  LayoutGrid,
  LineChart,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Moon,
  Palette,
  Rewind,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEFAULT_MARKET_PAIR,
  type BacktestResult,
  type BacktestSettings,
  type Candle,
  type MarketPair,
  type PlotLine,
  type StrategyPreset,
  type Ticker24h,
  type Timeframe,
} from './types/market';
import { STRATEGY_PRESETS } from './lib/presets';
import { evaluatePineIndicatorScript, runPineBacktest } from './lib/pineEngine';
import { evaluateVolumeAlert } from './lib/alertEvaluators';
import { formatAssetPrice, formatCompactUsd, truncateAddress } from './lib/format';
import { EthChart, type BarReplayControl, type SyncProgress } from './components/EthChart';
import { ChartAppearanceModal, type StyleTab } from './components/ChartAppearanceModal';
import { ChartQuickTradeBar } from './components/ChartQuickTradeBar';
import { LivePositionsDock } from './components/LivePositionsDock';
import {
  cancelLBankManualOrder,
  executeLBankManualTrade,
  fetchLBankStatus,
} from './lib/lbankClient';
import {
  cancelMexcManualOrder,
  executeMexcManualTrade,
  fetchMexcLivePositions,
  fetchMexcStatus,
} from './lib/mexcClient';
import {
  computeLiquidationPrice,
  computePositionPnl,
  getTradingExchangeShortName,
  loadTradingBook,
  saveTradingBook,
  useRealtimeBookPrices,
  type ClosedTradeRecord,
  type LiveOpenOrder,
  type LivePosition,
  type TradeMarginMode,
  type TradeMarketMode,
  type TradeOrderType,
  type TradingBookState,
} from './lib/realtimeTrading';
import { MultiChartTile } from './components/MultiChartTile';
import { MultiChartLayoutMenu } from './components/MultiChartLayoutMenu';
import {
  ensureSixteenPanes,
  loadMultiChartWorkspace,
  saveMultiChartWorkspace,
  type ChartGridLayout,
  type ChartPaneConfig,
} from './lib/multiChartWorkspace';
import {
  getCachedPaneCandles,
  seedCachedPaneCandles,
} from './lib/multiChartDataCache';
import {
  DEFAULT_CHART_STYLE,
  loadChartStyle,
  saveChartStyle,
  type ChartStyleConfig,
} from './lib/chartStylePrefs';
import { IndicatorsModal } from './components/IndicatorsModal';
import { IndicatorSettingsFloat } from './components/IndicatorSettingsFloat';
import { FloatingPineEditor } from './components/FloatingPineEditor';
import { FloatingPineStrategyModal } from './components/FloatingPineStrategyModal';
import { FloatingScriptCatalogModal } from './components/FloatingScriptCatalogModal';
import { WorkspaceProfilesModal } from './components/WorkspaceProfilesModal';
import {
  FloatingPriceAlertModal,
  type CreateAlertInput,
  type FloatingAlertTab,
} from './components/FloatingPriceAlertModal';
import {
  checkAlertCrossed,
  dispatchRemoteAlertChannels,
  getConditionLabelFa,
  getOrCreateAlertOwnerKey,
  loadAlertChannels,
  loadPriceAlerts,
  playAlertChime,
  requestBrowserNotificationPermission,
  saveAlertChannels,
  savePriceAlerts,
  syncCreateServerAlert,
  syncDeleteServerAlert,
  syncFetchServerAlerts,
  syncUpdateServerAlert,
  syncUpdateServerChannels,
  triggerBrowserNotification,
  type AlertChannelsConfig,
  type AlertKind,
  type PriceAlert,
  type TriggeredAlertToast,
} from './lib/priceAlerts';
import {
  createDefaultIndicatorConfig,
  generateIndicatorPineScript,
  getIndicatorDefinition,
  type ActiveIndicatorConfig,
} from './lib/technicalIndicators';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { DexTrendingModal } from './components/DexTrendingModal';
import { DexPlusWorkspace } from './components/DexPlusWorkspace';
import { AccountMenu } from './components/AccountMenu';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { AuthModal } from './components/AuthModal';
import { WalletNftModal, type ConnectedReadOnlyWallet } from './components/WalletNftModal';
import { AdminPanelModal } from './components/AdminPanelModal';
import { ChatRoomModal } from './components/ChatRoomModal';
import { PremiumUpgradeModal } from './components/PremiumUpgradeModal';
import { VipBadge } from './components/VipBadge';
import { AccessCountdownTimer } from './components/AccessCountdownTimer';
import { useLanguage } from './context/LanguageContext';
import {
  EVM_ADDRESS_RE,
  formatWalletConnectError,
  signAdminLoginChallenge,
} from './lib/evmWallet';
import {
  apiGetAccessStatus,
  apiGetAccountProfilesBackup,
  apiGetActivePineLibraries,
  apiGetPublishedPineCatalog,
  apiGetSiteSettings,
  apiLogoutWalletAdmin,
  apiRegisterConnectedWallet,
  apiRequestWalletAdminChallenge,
  apiSyncAccountProfilesBackup,
  apiVerifyWalletAdminSignature,
  buildPremiumFetchHeaders,
} from './lib/accessApi';
import { setRuntimePineLibraries } from './lib/pineLibraryRegistry';
import type {
  PineCatalogScript,
  SiteFeatureId,
  SiteSeoSettings,
  UserAccessStatus,
} from './types/access';
import {
  StrategyPanel,
  type BacktestMode,
  type LivePineIndicatorSession,
  type PanelTab,
  type RangeBacktestConfig,
  type RangeProgress,
} from './components/StrategyPanel';
import { useAuth } from './context/AuthContext';
import type { ChartDrawing } from './types/drawings';
import {
  apiDeleteServerScript,
  apiGetUserData,
  apiSaveServerDrawings,
  apiSaveServerProfiles,
  apiSaveServerScript,
  apiSaveServerWorkspace,
} from './lib/serverAccountApi';
import {
  buildProfilesBackupPayload,
  generateProfileId,
  mergeProfilesLists,
  parseProfilesBackupPayload,
  readLocalActiveProfileId,
  readLocalProfiles,
  sanitizeProfileName,
  sanitizeWorkspaceProfilesList,
  writeLocalActiveProfileId,
  writeLocalProfiles,
  type WorkspaceProfile,
} from './lib/workspaceProfiles';
import {
  createCloudPineScript,
  deleteCloudPineScript,
  extractStrategyNameFromPine,
  generateSafeScriptId,
  loadCloudWorkspace,
  readLocalScripts,
  readLocalWorkspace,
  sanitizeActivePair,
  sanitizeScriptCode,
  sanitizeScriptDescription,
  sanitizeScriptName,
  sanitizeSettings,
  saveCloudWorkspace,
  subscribeCloudPineScripts,
  updateCloudPineScript,
  writeLocalScripts,
  writeLocalWorkspace,
  type SavedPineScript,
} from './lib/userStorage';

const SECONDS_TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: '1s', label: '1s' },
  { id: '5s', label: '5s' },
  { id: '10s', label: '10s' },
  { id: '15s', label: '15s' },
  { id: '30s', label: '30s' },
  { id: '45s', label: '45s' },
];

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

const HISTORY_DEPTHS: { value: number; label: string; vipOnly?: boolean }[] = [
  { value: 1500, label: '1.5K' },
  { value: 10000, label: '10K' },
  { value: 50000, label: '50K' },
  { value: 150000, label: '150K' },
  { value: 300000, label: '300K' },
  { value: 3000000, label: '3M', vipOnly: true },
];

const LIVE_BACKTEST_MAX_CANDLES = 3_000_000;

const DEFAULT_SETTINGS: BacktestSettings = {
  initialCapital: 10000,
  positionSizeMode: 'percent',
  positionSizePct: 100,
  positionSizeUsd: 1000,
  compoundProfit: false,
  commissionPct: 0.05,
  stopLossPct: 2.5,
  takeProfitPct: 5,
  allowShort: true,
  reverseSignals: false,
  showRiskLevelsOnChart: false,
  liquidationEnabled: false,
  leverage: 10,
  marginMode: 'isolated',
};

const BLANK_PINE_TEMPLATE = `//@version=5
strategy("استراتژی جدید من", overlay=true)

fastLen = input.int(9, "EMA سریع")
slowLen = input.int(21, "EMA کند")

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)

plot(fast, "EMA 9", color=#3b82f6)
plot(slow, "EMA 21", color=#f59e0b)

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)

if ta.crossunder(fast, slow)
    strategy.close("Long")
`;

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
  const {
    user,
    serverUser,
    authMode,
    activeEmail,
    activeScopeKey,
    authReady,
    profileReady,
    openAuthModal,
  } = useAuth();
  const { lang } = useLanguage();
  const scopeKey = activeScopeKey;

  const initialGuestWorkspace = useMemo(
    () => readLocalWorkspace('guest', STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS),
    []
  );

  const [isDark, setIsDark] = useState(true);
  const [activePair, setActivePair] = useState<MarketPair>(
    () => initialGuestWorkspace?.activePair ?? DEFAULT_MARKET_PAIR
  );
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isTrendingOpen, setIsTrendingOpen] = useState(false);
  const [isDexPlusOpen, setIsDexPlusOpen] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isChatModalOpen, setIsChatModalOpen] = useState(false);
  const [chatGuestSupportMode, setChatGuestSupportMode] = useState(false);
  const [upgradePromptFeature, setUpgradePromptFeature] = useState<string | null>(null);
  const [connectedWallet, setConnectedWallet] = useState<ConnectedReadOnlyWallet | null>(null);
  const [accessStatus, setAccessStatus] = useState<UserAccessStatus | null>(null);
  const [isVerifyingWalletAdmin, setIsVerifyingWalletAdmin] = useState(false);
  const [walletAdminError, setWalletAdminError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'base' | 'quote' | 'pair' | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>(
    () => initialGuestWorkspace?.timeframe ?? '15m'
  );
  const [historyLimit, setHistoryLimit] = useState<number>(1500);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [deepHistoryMeta, setDeepHistoryMeta] = useState<{
    totalCount: number;
    windowOffset: number;
    windowSize: number;
    isPaging: boolean;
  } | null>(null);
  const [deepBacktestOutput, setDeepBacktestOutput] = useState<{
    result: BacktestResult;
    candleCount: number;
    oldestTime: number;
    newestTime: number;
    durationMs: number;
  } | null>(null);
  const [isDeepBacktestRunning, setIsDeepBacktestRunning] = useState(false);
  const deepBacktestAbortRef = useRef<AbortController | null>(null);
  const [dataSource, setDataSource] = useState<string>('MEXC Spot');
  const [latestTick, setLatestTick] = useState<Candle | null>(null);
  const [ticker, setTicker] = useState<Ticker24h | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);

  // Chart visibility controls (by default: ONLY signals ON, all other overlays OFF unless user changes them)
  const chartVisStorageKey = useMemo(() => {
    const safe = scopeKey.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 64) || 'guest';
    return `ethlab_chart_vis_v2_${safe}`;
  }, [scopeKey]);
  const readChartVisPrefs = useCallback((key: string) => {
    const defaults = {
      showVolume: false,
      showIndicators: false,
      showMarkers: true,
      showForexSessions: false,
    };
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      return {
        showVolume: typeof parsed.showVolume === 'boolean' ? parsed.showVolume : defaults.showVolume,
        showIndicators:
          typeof parsed.showIndicators === 'boolean' ? parsed.showIndicators : defaults.showIndicators,
        showMarkers: typeof parsed.showMarkers === 'boolean' ? parsed.showMarkers : defaults.showMarkers,
        showForexSessions:
          typeof parsed.showForexSessions === 'boolean'
            ? parsed.showForexSessions
            : defaults.showForexSessions,
      };
    } catch {
      return defaults;
    }
  }, []);
  const initialChartVis = useMemo(
    () => readChartVisPrefs('ethlab_chart_vis_v2_guest'),
    [readChartVisPrefs]
  );
  const [showVolume, setShowVolume] = useState<boolean>(initialChartVis.showVolume);
  const [showIndicators, setShowIndicators] = useState<boolean>(initialChartVis.showIndicators);
  const [showMarkers, setShowMarkers] = useState<boolean>(initialChartVis.showMarkers);
  const [showForexSessions, setShowForexSessions] = useState<boolean>(initialChartVis.showForexSessions);
  const hydratedChartVisKeyRef = useRef<string | null>(null);
  const [chartStyle, setChartStyle] = useState<ChartStyleConfig>(() => loadChartStyle('guest'));
  const hydratedChartStyleScopeRef = useRef<string | null>(null);
  const [isChartStyleModalOpen, setIsChartStyleModalOpen] = useState(false);
  const [chartStyleInitialTab, setChartStyleInitialTab] = useState<StyleTab | undefined>(undefined);
  const [tradingBook, setTradingBook] = useState<TradingBookState>(() => loadTradingBook('guest'));
  const hydratedTradingBookScopeRef = useRef<string | null>(null);
  const [lbankLiveConnected, setLbankLiveConnected] = useState<boolean>(false);
  const [mexcLiveConnected, setMexcLiveConnected] = useState<boolean>(false);
  const [mexcLiveSyncedAt, setMexcLiveSyncedAt] = useState<number | null>(null);
  const [tradeSubmitting, setTradeSubmitting] = useState<'buy' | 'sell' | null>(null);
  const [tradeFeedback, setTradeFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [closingPositionId, setClosingPositionId] = useState<string | null>(null);
  const [cancelingOrderId, setCancelingOrderId] = useState<string | null>(null);
  const tradeFeedbackTimerRef = useRef<number | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [focusTime, setFocusTime] = useState<number | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);

  // Built-in Famous Technical Indicators (unlimited count, strictly 1 of each)
  const indicatorsStorageKey = useMemo(() => {
    const safe = scopeKey.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 64) || 'guest';
    return `ethlab_tech_indicators_v1_${safe}`;
  }, [scopeKey]);
  const [activeIndicators, setActiveIndicators] = useState<ActiveIndicatorConfig[]>([]);
  const hydratedIndicatorsKeyRef = useRef<string | null>(null);
  const [isIndicatorsModalOpen, setIsIndicatorsModalOpen] = useState(false);
  const [floatingSettingsId, setFloatingSettingsId] = useState<string | null>(null);
  const [isFloatingPineOpen, setIsFloatingPineOpen] = useState(false);
  const [isFloatingStrategySettingsOpen, setIsFloatingStrategySettingsOpen] = useState(false);
  const [isFloatingScriptCatalogOpen, setIsFloatingScriptCatalogOpen] = useState(false);
  const [isProfilesModalOpen, setIsProfilesModalOpen] = useState(false);
  const [workspaceProfiles, setWorkspaceProfiles] = useState<WorkspaceProfile[]>(() =>
    readLocalProfiles(scopeKey, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS)
  );
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() =>
    readLocalActiveProfileId(scopeKey)
  );
  const hydratedProfilesScopeRef = useRef<string | null>(scopeKey);

  // Price, Oscillator & Pine Script Alerts (24/7 Server + Browser + Telegram + Webhook)
  const alertOwnerKey = useMemo(() => getOrCreateAlertOwnerKey(scopeKey), [scopeKey]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => loadPriceAlerts(scopeKey));
  const [alertChannels, setAlertChannels] = useState<AlertChannelsConfig>(() => loadAlertChannels(scopeKey));
  const hydratedAlertsScopeRef = useRef<string | null>(scopeKey);
  const [isPriceAlertModalOpen, setIsPriceAlertModalOpen] = useState(false);
  const [alertModalTab, setAlertModalTab] = useState<FloatingAlertTab>('create');
  const [alertModalKind, setAlertModalKind] = useState<AlertKind>('price');
  const [alertDraftPrice, setAlertDraftPrice] = useState<number | null>(null);
  const [alertDraftNonce, setAlertDraftNonce] = useState<number>(0);
  const [serverTelegramConfigured, setServerTelegramConfigured] = useState(false);
  const [serverWorkerActive, setServerWorkerActive] = useState(false);
  const [triggeredAlertToasts, setTriggeredAlertToasts] = useState<TriggeredAlertToast[]>([]);
  const prevAlertPriceRef = useRef<{ pairId: string; price: number } | null>(null);
  const seenServerEventIdsRef = useRef<Set<string>>(new Set());
  const lastServerEventTsRef = useRef<number>(Date.now() - 5 * 60_000);
  const localTriggeredAtByAlertRef = useRef<Map<string, number>>(new Map());
  const lastVolumeAlertBarRef = useRef<Map<string, number>>(new Map());
  const priceAlertsRef = useRef<PriceAlert[]>(priceAlerts);
  const alertChannelsRef = useRef<AlertChannelsConfig>(alertChannels);
  priceAlertsRef.current = priceAlerts;
  alertChannelsRef.current = alertChannels;

  // Live Candle Bar Replay state
  const [replayActive, setReplayActive] = useState(false);
  const [replayMode, setReplayMode] = useState<'picking' | 'paused' | 'playing'>('picking');
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);

  const [liveStrategyError, setLiveStrategyError] = useState<string | null>(null);
  const [liveStrategyPreviewPlots, setLiveStrategyPreviewPlots] = useState<PlotLine[] | null>(null);
  const lastLiveEvalRef = useRef<{
    script: string;
    candles: Candle[];
    settings: BacktestSettings;
    result: BacktestResult;
  } | null>(null);
  const [editingPineIndicatorId, setEditingPineIndicatorId] = useState<string | null>(null);
  const [editingPineDraft, setEditingPineDraft] = useState<string>('');

  // Load alerts & channels whenever user storage scope changes
  useEffect(() => {
    hydratedAlertsScopeRef.current = null;
    setPriceAlerts(loadPriceAlerts(scopeKey));
    setAlertChannels(loadAlertChannels(scopeKey));
    seenServerEventIdsRef.current.clear();
    hydratedAlertsScopeRef.current = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    if (hydratedAlertsScopeRef.current !== scopeKey) return;
    savePriceAlerts(scopeKey, priceAlerts);
  }, [scopeKey, priceAlerts]);

  useEffect(() => {
    if (hydratedAlertsScopeRef.current !== scopeKey) return;
    saveAlertChannels(scopeKey, alertChannels);
  }, [scopeKey, alertChannels]);

  // Debounced sync of Telegram/Webhook channel credentials to existing 24/7 server alerts
  useEffect(() => {
    if (hydratedAlertsScopeRef.current !== scopeKey) return;
    const hasServerAlerts = priceAlertsRef.current.some((a) => a.serverEnabled);
    if (!hasServerAlerts) return;
    const t = window.setTimeout(() => {
      void syncUpdateServerChannels({ ownerKey: alertOwnerKey, channels: alertChannels });
    }, 750);
    return () => window.clearTimeout(t);
  }, [
    scopeKey,
    alertOwnerKey,
    alertChannels.telegramBotToken,
    alertChannels.telegramChatId,
    alertChannels.webhookUrl,
    alertChannels.webhookSecret,
    alertChannels.exchangeWebhook.presetId,
    alertChannels.exchangeWebhook.webhookUrl,
    alertChannels.exchangeWebhook.signalToken,
    alertChannels.exchangeWebhook.botId,
    alertChannels.exchangeWebhook.symbolOverride,
    alertChannels.exchangeWebhook.orderSize,
    alertChannels.exchangeWebhook.buyOrderType,
    alertChannels.exchangeWebhook.sellOrderType,
    alertChannels.exchangeWebhook.limitOffsetPct,
    alertChannels.exchangeWebhook.customTemplate,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/alerts/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { serverTelegramConfigured?: boolean; backgroundWorkerEnabled?: boolean } | null) => {
        if (!cancelled && data) {
          if (typeof data.serverTelegramConfigured === 'boolean') {
            setServerTelegramConfigured(data.serverTelegramConfigured);
          }
          if (typeof data.backgroundWorkerEnabled === 'boolean') {
            setServerWorkerActive(data.backgroundWorkerEnabled);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll 24/7 server alert engine to sync alert state & surface server-triggered alerts in browser
  useEffect(() => {
    let cancelled = false;
    const pollServerAlerts = async () => {
      const resp = await syncFetchServerAlerts({
        ownerKey: alertOwnerKey,
        since: lastServerEventTsRef.current,
      });
      if (cancelled || !resp || !resp.ok) return;
      setServerWorkerActive(Boolean(resp.workerRunning));

      if (Array.isArray(resp.alerts) && resp.alerts.length > 0) {
        const byId = new Map(resp.alerts.map((s) => [s.id, s]));
        setPriceAlerts((prev) => {
          let changed = false;
          const next = prev.map((local) => {
            const srv = byId.get(local.id);
            if (!srv) return local;
            if (
              local.active !== srv.active ||
              local.triggerCount !== srv.triggerCount ||
              local.lastTriggeredAt !== srv.lastTriggeredAt ||
              local.lastSignalSummary !== srv.lastSignalSummary ||
              local.lastDeliverySummary !== srv.lastDeliverySummary ||
              local.lastCheckedAt !== srv.lastCheckedAt ||
              local.lastEvalError !== srv.lastEvalError ||
              local.exchangePresetId !== srv.exchangePresetId ||
              local.exchangeOrderSize !== srv.exchangeOrderSize ||
              local.exchangeBuyOrderType !== srv.exchangeBuyOrderType ||
              local.exchangeSellOrderType !== srv.exchangeSellOrderType ||
              (typeof srv.hasExchange === 'boolean' && Boolean(local.channels.exchange) !== srv.hasExchange) ||
              !local.serverSynced
            ) {
              changed = true;
              return {
                ...local,
                active: srv.active,
                triggerCount: Math.max(local.triggerCount, srv.triggerCount),
                lastTriggeredAt: srv.lastTriggeredAt ?? local.lastTriggeredAt,
                lastTriggeredBarTime: srv.lastTriggeredBarTime ?? local.lastTriggeredBarTime,
                lastSignalSummary: srv.lastSignalSummary ?? local.lastSignalSummary,
                lastDeliverySummary: srv.lastDeliverySummary ?? local.lastDeliverySummary,
                lastCheckedAt: srv.lastCheckedAt ?? local.lastCheckedAt,
                lastEvalError: srv.lastEvalError,
                exchangePresetId: srv.exchangePresetId ?? local.exchangePresetId,
                exchangeOrderSize: srv.exchangeOrderSize ?? local.exchangeOrderSize,
                exchangeBuyOrderType: srv.exchangeBuyOrderType ?? local.exchangeBuyOrderType,
                exchangeSellOrderType: srv.exchangeSellOrderType ?? local.exchangeSellOrderType,
                channels:
                  typeof srv.hasExchange === 'boolean'
                    ? { ...local.channels, exchange: srv.hasExchange }
                    : local.channels,
                serverSynced: true,
              };
            }
            return local;
          });
          return changed ? next : prev;
        });
      }

      if (Array.isArray(resp.events) && resp.events.length > 0) {
        const freshEvents = resp.events.filter((ev) => !seenServerEventIdsRef.current.has(ev.id));
        if (freshEvents.length > 0) {
          let playedChime = false;
          const newToasts: TriggeredAlertToast[] = [];

          for (const ev of freshEvents) {
            seenServerEventIdsRef.current.add(ev.id);
            if (ev.triggeredAt > lastServerEventTsRef.current) {
              lastServerEventTsRef.current = ev.triggeredAt;
            }

            // Avoid double sound/toast if browser just locally fired this exact price or volume alert within 25s
            const localFireTs = localTriggeredAtByAlertRef.current.get(ev.alertId) ?? 0;
            if ((ev.kind === 'price' || ev.kind === 'volume') && Math.abs(ev.triggeredAt - localFireTs) < 25_000) {
              continue;
            }

            const matchedLocal = priceAlertsRef.current.find((a) => a.id === ev.alertId);
            const wantSound = matchedLocal ? matchedLocal.channels.sound : alertChannelsRef.current.soundEnabled;
            const wantBrowser = matchedLocal ? matchedLocal.channels.browser : alertChannelsRef.current.browserEnabled;

            if (wantSound && !playedChime) {
              playAlertChime();
              playedChime = true;
            }
            if (wantBrowser) {
              const titlePrefix =
                ev.kind === 'pine'
                  ? 'سیگنال پاین‌اسکریپت'
                  : ev.kind === 'oscillator'
                    ? 'هشدار اسیلاتور'
                    : ev.kind === 'volume'
                      ? 'هشدار حجم'
                      : 'هشدار قیمت';
              triggerBrowserNotification(
                `${titlePrefix} ${ev.pairLabel}${ev.timeframe ? ` (${ev.timeframe})` : ''}`,
                ev.signalSummary || ev.message
              );
            }

            newToasts.push({
              id: ev.id,
              alertId: ev.alertId,
              kind: ev.kind,
              pairLabel: ev.pairLabel,
              targetPrice: ev.targetPrice,
              triggeredPrice: ev.triggeredPrice,
              condition: 'crossing',
              signalSummary: ev.signalSummary,
              message: ev.message,
              triggeredAt: ev.triggeredAt,
              deliverySummary: ev.deliverySummary || 'ارسال از موتور سرور ۲۴/۷',
            });
          }

          if (newToasts.length > 0) {
            setTriggeredAlertToasts((prev) => [...newToasts, ...prev].slice(0, 4));
          }
        }
      }
    };

    void pollServerAlerts();
    const id = window.setInterval(() => {
      if (
        isPriceAlertModalOpen ||
        isFloatingStrategySettingsOpen ||
        priceAlertsRef.current.some((a) => a.serverEnabled && a.active)
      ) {
        void pollServerAlerts();
      }
    }, 3_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [alertOwnerKey, isPriceAlertModalOpen, isFloatingStrategySettingsOpen]);

  useEffect(() => {
    hydratedIndicatorsKeyRef.current = null;
    try {
      const raw = window.localStorage.getItem(indicatorsStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const seen = new Set<string>();
          const valid: ActiveIndicatorConfig[] = [];
          for (const item of parsed) {
            if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
            if (!getIndicatorDefinition(item.id)) continue;
            seen.add(item.id);
            const fallback = createDefaultIndicatorConfig(item.id);
            if (!fallback) continue;
            const mergedParams: Record<string, number> = { ...fallback.params };
            if (item.params && typeof item.params === 'object') {
              for (const [k, v] of Object.entries(item.params)) {
                if (typeof v === 'number' && Number.isFinite(v)) mergedParams[k] = v;
              }
            }
            const loadedColor =
              typeof item.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.color)
                ? item.color
                : undefined;
            const loadedWidth =
              item.lineWidth === 1 || item.lineWidth === 2 || item.lineWidth === 3 || item.lineWidth === 4
                ? item.lineWidth
                : undefined;
            const loadedStyle =
              item.lineStyle === 'solid' || item.lineStyle === 'dashed' || item.lineStyle === 'dotted'
                ? item.lineStyle
                : undefined;
            const loadedPineCode =
              typeof item.customPineCode === 'string' && item.customPineCode.trim().length > 0
                ? item.customPineCode
                : undefined;
            valid.push({
              id: item.id,
              visible: item.visible !== false,
              params: mergedParams,
              ...(loadedColor ? { color: loadedColor } : {}),
              ...(loadedWidth ? { lineWidth: loadedWidth } : {}),
              ...(loadedStyle ? { lineStyle: loadedStyle } : {}),
              ...(loadedPineCode ? { customPineCode: loadedPineCode } : {}),
            });
          }
          setActiveIndicators(valid);
        } else {
          setActiveIndicators([]);
        }
      } else {
        setActiveIndicators([]);
      }
    } catch {
      setActiveIndicators([]);
    }
    hydratedIndicatorsKeyRef.current = indicatorsStorageKey;
  }, [indicatorsStorageKey]);

  useEffect(() => {
    if (hydratedIndicatorsKeyRef.current !== indicatorsStorageKey) return;
    try {
      window.localStorage.setItem(indicatorsStorageKey, JSON.stringify(activeIndicators));
    } catch {
      // Ignore storage quota errors
    }
  }, [activeIndicators, indicatorsStorageKey]);

  const handleToggleIndicator = useCallback((id: string) => {
    setActiveIndicators((prev) => {
      if (prev.some((item) => item.id === id)) {
        setFloatingSettingsId((curr) => (curr === id ? null : curr));
        setEditingPineIndicatorId((curr) => (curr === id ? null : curr));
        return prev.filter((item) => item.id !== id);
      }
      const created = createDefaultIndicatorConfig(id);
      if (!created) return prev;
      return [...prev, created];
    });
    setShowIndicators(true);
  }, []);

  const handleToggleIndicatorVisible = useCallback((id: string) => {
    setActiveIndicators((prev) =>
      prev.map((item) => (item.id === id ? { ...item, visible: !item.visible } : item))
    );
  }, []);

  const handleUpdateIndicatorParams = useCallback(
    (id: string, nextParams: Record<string, number>) => {
      setActiveIndicators((prev) =>
        prev.map((item) => (item.id === id ? { ...item, params: nextParams } : item))
      );
    },
    []
  );

  const handleUpdateIndicatorStyle = useCallback(
    (
      id: string,
      patch: Partial<Pick<ActiveIndicatorConfig, 'color' | 'lineWidth' | 'lineStyle'>>
    ) => {
      setActiveIndicators((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
      );
    },
    []
  );

  const handleResetIndicatorParams = useCallback((id: string) => {
    const defCfg = createDefaultIndicatorConfig(id);
    if (!defCfg) return;
    setActiveIndicators((prev) =>
      prev.map((item) =>
        item.id === id
          ? { id: item.id, visible: item.visible, params: defCfg.params }
          : item
      )
    );
    setEditingPineIndicatorId((curr) => {
      if (curr === id) {
        setEditingPineDraft(generateIndicatorPineScript(defCfg));
      }
      return curr;
    });
  }, []);

  const handleRemoveIndicator = useCallback((id: string) => {
    setActiveIndicators((prev) => prev.filter((item) => item.id !== id));
    setFloatingSettingsId((curr) => (curr === id ? null : curr));
    setEditingPineIndicatorId((curr) => (curr === id ? null : curr));
  }, []);

  const handleClearAllIndicators = useCallback(() => {
    setActiveIndicators([]);
    setFloatingSettingsId(null);
    setEditingPineIndicatorId(null);
  }, []);

  const handleOpenIndicatorInPine = useCallback(
    (id: string) => {
      const existing = activeIndicators.find((item) => item.id === id);
      const targetCfg = existing
        ? { ...existing, visible: true }
        : createDefaultIndicatorConfig(id);
      if (!targetCfg) return;

      if (!existing) {
        setActiveIndicators((prev) =>
          prev.some((item) => item.id === id) ? prev : [...prev, targetCfg]
        );
      } else if (!existing.visible) {
        setActiveIndicators((prev) =>
          prev.map((item) => (item.id === id ? { ...item, visible: true } : item))
        );
      }

      const initialCode =
        targetCfg.customPineCode && targetCfg.customPineCode.trim().length > 0
          ? targetCfg.customPineCode
          : generateIndicatorPineScript(targetCfg);

      setEditingPineIndicatorId(id);
      setEditingPineDraft(initialCode);
      setIsIndicatorsModalOpen(false);
      setFloatingSettingsId(null);
      if (!isFloatingPineOpen) {
        setActiveTab('editor');
        window.setTimeout(() => {
          panelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
      }
    },
    [activeIndicators, isFloatingPineOpen]
  );

  const handleChangeIndicatorPineCode = useCallback(
    (nextCode: string) => {
      setEditingPineDraft(nextCode);
      if (!editingPineIndicatorId) return;
      setActiveIndicators((prev) =>
        prev.map((item) =>
          item.id === editingPineIndicatorId
            ? { ...item, visible: true, customPineCode: nextCode }
            : item
        )
      );
    },
    [editingPineIndicatorId]
  );

  const handleResetIndicatorPineCode = useCallback(() => {
    if (!editingPineIndicatorId) return;
    const current = activeIndicators.find((item) => item.id === editingPineIndicatorId);
    const fallback = createDefaultIndicatorConfig(editingPineIndicatorId);
    const baseCfg = current
      ? {
          id: current.id,
          visible: current.visible,
          params: current.params,
          ...(current.color ? { color: current.color } : {}),
          ...(current.lineWidth ? { lineWidth: current.lineWidth } : {}),
          ...(current.lineStyle ? { lineStyle: current.lineStyle } : {}),
        }
      : fallback;
    if (!baseCfg) return;

    setActiveIndicators((prev) =>
      prev.map((item) => {
        if (item.id !== editingPineIndicatorId) return item;
        const { customPineCode: _removed, ...rest } = item;
        return rest;
      })
    );
    setEditingPineDraft(generateIndicatorPineScript(baseCfg));
  }, [editingPineIndicatorId, activeIndicators]);

  const handleExitIndicatorPineEdit = useCallback(() => {
    setEditingPineIndicatorId(null);
  }, []);

  const floatingIndicatorConfig = useMemo(
    () =>
      floatingSettingsId
        ? activeIndicators.find((item) => item.id === floatingSettingsId) ?? null
        : null,
    [activeIndicators, floatingSettingsId]
  );

  const editingIndicatorSession = useMemo<LivePineIndicatorSession | null>(() => {
    if (!editingPineIndicatorId) return null;
    const cfg = activeIndicators.find((item) => item.id === editingPineIndicatorId);
    const def = getIndicatorDefinition(editingPineIndicatorId);
    if (!cfg || !def) return null;
    let evalError: string | null = null;
    if (candles.length > 0 && editingPineDraft.trim().length > 0) {
      const res = evaluatePineIndicatorScript(editingPineDraft, candles);
      evalError =
        res.error ??
        (res.series.length === 0
          ? 'حداقل یک دستور plot(...) برای رسم روی چارت لازم است.'
          : null);
    }
    return {
      id: def.id,
      shortName: def.shortName,
      nameFa: def.nameFa,
      code: editingPineDraft,
      error: evalError,
      isCustomized: Boolean(cfg.customPineCode && cfg.customPineCode.trim().length > 0),
    };
  }, [editingPineIndicatorId, activeIndicators, editingPineDraft, candles]);

  // Dynamic Site Name & Google SEO Meta settings (admin-configurable)
  const [siteSettings, setSiteSettings] = useState<SiteSeoSettings | null>(null);
  const siteBrandName = siteSettings?.siteName?.trim() || 'ETHLab';

  const applySiteSeoToDocument = useCallback((s: SiteSeoSettings) => {
    if (typeof document === 'undefined') return;
    document.title = s.metaTitle || s.siteName || 'ETHLab';
    if (s.htmlLang) {
      document.documentElement.lang = s.htmlLang;
    }

    const upsertMeta = (attr: 'name' | 'property', key: string, value: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!value) {
        if (el) el.remove();
        return;
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    const keywordsStr = Array.isArray(s.metaKeywords) ? s.metaKeywords.join(', ') : '';
    const origin = s.canonicalUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    const ogImg =
      s.ogImageUrl && s.ogImageUrl.startsWith('/') && origin
        ? `${origin}${s.ogImageUrl}`
        : s.ogImageUrl || '';

    upsertMeta('name', 'description', s.metaDescription || '');
    upsertMeta('name', 'keywords', keywordsStr);
    upsertMeta('name', 'robots', s.robotsIndex ? 'index, follow, max-image-preview:large' : 'noindex, nofollow');
    upsertMeta('name', 'author', s.author || s.siteName || '');
    upsertMeta('name', 'application-name', s.siteName || '');
    upsertMeta('name', 'google-site-verification', s.googleSiteVerification || '');
    upsertMeta('property', 'og:site_name', s.siteName || '');
    upsertMeta('property', 'og:title', s.metaTitle || s.siteName || '');
    upsertMeta('property', 'og:description', s.metaDescription || '');
    upsertMeta('property', 'og:url', origin);
    upsertMeta('property', 'og:image', ogImg);
    upsertMeta('name', 'twitter:card', ogImg ? 'summary_large_image' : 'summary');
    upsertMeta('name', 'twitter:title', s.metaTitle || s.siteName || '');
    upsertMeta('name', 'twitter:description', s.metaDescription || '');
    upsertMeta('name', 'twitter:image', ogImg);

    let canonicalEl = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (origin) {
      if (!canonicalEl) {
        canonicalEl = document.createElement('link');
        canonicalEl.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalEl);
      }
      canonicalEl.setAttribute('href', origin);
    } else if (canonicalEl) {
      canonicalEl.remove();
    }

    let ldEl = document.getElementById('site-seo-jsonld') as HTMLScriptElement | null;
    if (!ldEl) {
      ldEl = document.createElement('script');
      ldEl.id = 'site-seo-jsonld';
      ldEl.type = 'application/ld+json';
      document.head.appendChild(ldEl);
    }
    ldEl.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: s.siteName,
      alternateName: s.metaTitle,
      description: s.metaDescription,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'All',
      inLanguage: s.htmlLang,
      ...(keywordsStr ? { keywords: keywordsStr } : {}),
      ...(origin ? { url: origin } : {}),
      ...(ogImg ? { image: ogImg } : {}),
    });
  }, []);

  useEffect(() => {
    let active = true;
    void apiGetSiteSettings()
      .then((s) => {
        if (!active) return;
        setSiteSettings(s);
        applySiteSeoToDocument(s);
      })
      .catch(() => {
        // fallback to server-injected HTML meta
      });
    return () => {
      active = false;
    };
  }, [applySiteSeoToDocument]);

  // Strategy & Backtest state (isolated per Gmail UID or guest)
  const [activeTab, setActiveTab] = useState<PanelTab>('editor');
  const [backtestMode, setBacktestMode] = useState<BacktestMode>('chart');
  const [activePresetId, setActivePresetId] = useState<string>(STRATEGY_PRESETS[0].id);
  const [savedScripts, setSavedScripts] = useState<SavedPineScript[]>(() =>
    readLocalScripts('guest')
  );
  const [activeSavedScriptId, setActiveSavedScriptId] = useState<string | null>(() => {
    const candidate = initialGuestWorkspace?.activeScriptId || '';
    return candidate ? candidate : null;
  });
  const [publishedCatalogScripts, setPublishedCatalogScripts] = useState<PineCatalogScript[]>([]);
  const [activeCatalogScriptId, setActiveCatalogScriptId] = useState<string | null>(null);
  const [script, setScript] = useState<string>(
    () => initialGuestWorkspace?.draftScript || STRATEGY_PRESETS[0].code
  );
  const [appliedScript, setAppliedScript] = useState<string>(script);

  const refreshPineCatalog = useCallback(async () => {
    try {
      const [libsRes, pubRes] = await Promise.all([
        apiGetActivePineLibraries().catch(() => null),
        apiGetPublishedPineCatalog(connectedWallet?.address ?? null).catch(() => null),
      ]);
      if (libsRes) {
        setRuntimePineLibraries(libsRes);
      }
      if (pubRes?.scripts) {
        setPublishedCatalogScripts(pubRes.scripts);
      }
    } catch {
      // non-fatal background sync
    }
  }, [connectedWallet?.address]);

  useEffect(() => {
    void refreshPineCatalog();
  }, [refreshPineCatalog, authMode, activeEmail, connectedWallet?.address, accessStatus?.effectiveTier]);
  const [isSavingScript, setIsSavingScript] = useState(false);
  const [justSavedFlash, setJustSavedFlash] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [guestScriptsSnapshot, setGuestScriptsSnapshot] = useState<SavedPineScript[]>(() =>
    readLocalScripts('guest')
  );

  const [settings, setSettings] = useState<BacktestSettings>(
    () => initialGuestWorkspace?.settings ?? DEFAULT_SETTINGS
  );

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
  const activeSyncAbortRef = useRef<AbortController | null>(null);
  const rangeAbortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const copyResetTimerRef = useRef<number | null>(null);
  const justSavedTimerRef = useRef<number | null>(null);
  const hydratedScopeRef = useRef<string | null>(null);
  const cloudWorkspaceExistsRef = useRef<boolean>(false);
  const lastCloudWorkspaceJsonRef = useRef<string>('');
  const serverHydratedScopeRef = useRef<string | null>(null);
  const lastServerWorkspaceJsonRef = useRef<string>('');
  const [serverDrawingsByPair, setServerDrawingsByPair] = useState<
    Record<string, ChartDrawing[]> | null
  >(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Fetch and keep Free / 7-day Trial / Premium / Admin access status synced with server
  const refreshAccessStatus = useCallback(async (walletOverride?: string | null) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      const targetWallet =
        walletOverride !== undefined ? walletOverride : connectedWallet?.address ?? null;
      const status = await apiGetAccessStatus(targetWallet);
      setAccessStatus(status);
    } catch (err) {
      if (err instanceof TypeError) {
        console.warn('Access status sync paused (transient network/server restart):', err.message);
      } else {
        console.warn('Access status sync warning:', err);
      }
    }
  }, [connectedWallet?.address]);

  useEffect(() => {
    if (!authReady) return;
    void refreshAccessStatus();
    const interval = window.setInterval(() => {
      void refreshAccessStatus();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [authReady, authMode, activeEmail, user?.uid, connectedWallet?.address, refreshAccessStatus]);

  const handleWalletConnected = useCallback(
    (wallet: ConnectedReadOnlyWallet) => {
      setWalletAdminError(null);
      setConnectedWallet(wallet);
      apiRegisterConnectedWallet({
        address: wallet.address,
        walletName: wallet.walletName,
        brand: wallet.brand,
      })
        .then((status) => setAccessStatus(status))
        .catch(() => {
          void refreshAccessStatus(wallet.address);
        });
    },
    [refreshAccessStatus]
  );

  const handleVerifyWalletAdmin = useCallback(async () => {
    if (!connectedWallet?.provider || !connectedWallet.address || isVerifyingWalletAdmin) return;
    setIsVerifyingWalletAdmin(true);
    setWalletAdminError(null);
    try {
      const challenge = await apiRequestWalletAdminChallenge(connectedWallet.address);
      const signature = await signAdminLoginChallenge(
        connectedWallet.provider,
        connectedWallet.address,
        challenge.message
      );
      const nextStatus = await apiVerifyWalletAdminSignature(connectedWallet.address, signature);
      setAccessStatus(nextStatus);
      if (nextStatus.isAdmin) {
        setIsAdminModalOpen(true);
      }
    } catch (err) {
      setWalletAdminError(formatWalletConnectError(err));
    } finally {
      setIsVerifyingWalletAdmin(false);
    }
  }, [connectedWallet, isVerifyingWalletAdmin]);

  // Passive read-only listener for wallet account switches inside Rabby / MetaMask
  useEffect(() => {
    const provider = connectedWallet?.provider;
    if (!provider || typeof provider.on !== 'function') return;
    const handleAccountsChanged = (accounts: unknown) => {
      setWalletAdminError(null);
      if (!Array.isArray(accounts) || typeof accounts[0] !== 'string' || !EVM_ADDRESS_RE.test(accounts[0])) {
        setConnectedWallet(null);
        setIsAdminModalOpen(false);
        void apiLogoutWalletAdmin().finally(() => {
          void refreshAccessStatus(null);
        });
        return;
      }
      const nextAddress = accounts[0];
      void apiLogoutWalletAdmin().finally(() => {
        setConnectedWallet((prev) => {
          if (!prev) return null;
          const updated = { ...prev, address: nextAddress };
          void apiRegisterConnectedWallet({
            address: updated.address,
            walletName: updated.walletName,
            brand: updated.brand,
          })
            .then((status) => setAccessStatus(status))
            .catch(() => {
              void refreshAccessStatus(nextAddress);
            });
          return updated;
        });
      });
    };
    provider.on('accountsChanged', handleAccountsChanged);
    return () => {
      provider.removeListener?.('accountsChanged', handleAccountsChanged);
    };
  }, [connectedWallet?.provider, refreshAccessStatus]);

  const isGuest = !activeEmail && !connectedWallet;
  const hasPremiumAccess = Boolean(accessStatus?.hasPremium);
  const isOwnerAdmin = Boolean(accessStatus?.isAdmin);
  const chatMenuEnabled = accessStatus ? accessStatus.chatMenuEnabled !== false : true;

  const TIMEZONES = useMemo(() => [
    { id: 'local', label: 'Local (Browser)' },
    { id: 'UTC', label: 'UTC (GMT+0)' },
    { id: 'Asia/Tehran', label: 'Tehran (Iran)' },
    { id: 'Europe/London', label: 'London (UK)' },
    { id: 'America/New_York', label: 'New York (USA)' },
    { id: 'Asia/Tokyo', label: 'Tokyo (Japan)' },
    { id: 'Asia/Dubai', label: 'Dubai (UAE)' },
    { id: 'Europe/Paris', label: 'Paris (France)' },
    { id: 'Europe/Berlin', label: 'Berlin (Germany)' },
    { id: 'Europe/Moscow', label: 'Moscow (Russia)' },
    { id: 'Asia/Shanghai', label: 'Beijing / Shanghai (China)' },
    { id: 'Asia/Singapore', label: 'Singapore' },
    { id: 'Asia/Hong_Kong', label: 'Hong Kong' },
    { id: 'America/Toronto', label: 'Ottawa / Toronto (Canada)' },
    { id: 'Europe/Zurich', label: 'Bern / Zurich (Switzerland)' },
    { id: 'Europe/Frankfurt', label: 'Frankfurt (Germany)' },
    { id: 'Asia/Seoul', label: 'Seoul (South Korea)' },
    { id: 'Asia/Kolkata', label: 'New Delhi / Mumbai (India)' },
    { id: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires (Argentina)' },
    { id: 'Africa/Cairo', label: 'Cairo (Egypt)' },
    { id: 'Asia/Riyadh', label: 'Riyadh (Saudi Arabia)' },
    { id: 'Australia/Sydney', label: 'Canberra / Sydney (Australia)' },
    { id: 'Pacific/Auckland', label: 'Wellington (New Zealand)' },
    { id: 'America/Sao_Paulo', label: 'Brasilia / Sao Paulo (Brazil)' },
    { id: 'America/Mexico_City', label: 'Mexico City (Mexico)' },
    { id: 'America/Los_Angeles', label: 'Los Angeles (US Pacific)' },
    { id: 'America/Chicago', label: 'Chicago (US Central)' },
    { id: 'Europe/Istanbul', label: 'Ankara / Istanbul (Turkey)' },
    { id: 'Europe/Madrid', label: 'Madrid (Spain)' },
    { id: 'Europe/Rome', label: 'Rome (Italy)' },
    { id: 'Europe/Amsterdam', label: 'Amsterdam (Netherlands)' },
    { id: 'Europe/Brussels', label: 'Brussels (Belgium)' },
    { id: 'Europe/Vienna', label: 'Vienna (Austria)' },
    { id: 'Europe/Stockholm', label: 'Stockholm (Sweden)' },
    { id: 'Europe/Warsaw', label: 'Warsaw (Poland)' },
    { id: 'Europe/Athens', label: 'Athens (Greece)' },
    { id: 'Europe/Lisbon', label: 'Lisbon (Portugal)' },
    { id: 'Europe/Dublin', label: 'Dublin (Ireland)' },
    { id: 'Europe/Oslo', label: 'Oslo (Norway)' },
    { id: 'Europe/Copenhagen', label: 'Copenhagen (Denmark)' },
    { id: 'Europe/Helsinki', label: 'Helsinki (Finland)' },
    { id: 'Europe/Prague', label: 'Prague (Czechia)' },
    { id: 'Europe/Budapest', label: 'Budapest (Hungary)' },
    { id: 'Europe/Kyiv', label: 'Kyiv (Ukraine)' },
    { id: 'Asia/Bangkok', label: 'Bangkok (Thailand)' },
    { id: 'Asia/Jakarta', label: 'Jakarta (Indonesia)' },
    { id: 'Asia/Kuala_Lumpur', label: 'Kuala Lumpur (Malaysia)' },
    { id: 'Asia/Manila', label: 'Manila (Philippines)' },
    { id: 'Asia/Taipei', label: 'Taipei (Taiwan)' },
    { id: 'Asia/Karachi', label: 'Islamabad / Karachi (Pakistan)' },
    { id: 'Asia/Baghdad', label: 'Baghdad (Iraq)' },
    { id: 'Asia/Kabul', label: 'Kabul (Afghanistan)' },
    { id: 'Asia/Baku', label: 'Baku (Azerbaijan)' },
    { id: 'Asia/Yerevan', label: 'Yerevan (Armenia)' },
    { id: 'Asia/Tbilisi', label: 'Tbilisi (Georgia)' },
    { id: 'Asia/Qatar', label: 'Doha (Qatar)' },
    { id: 'Asia/Kuwait', label: 'Kuwait City (Kuwait)' },
    { id: 'Asia/Muscat', label: 'Muscat (Oman)' },
    { id: 'Africa/Johannesburg', label: 'Pretoria (South Africa)' },
    { id: 'Africa/Nairobi', label: 'Nairobi (Kenya)' },
    { id: 'Africa/Lagos', label: 'Abuja / Lagos (Nigeria)' },
    { id: 'America/Bogota', label: 'Bogota (Colombia)' },
    { id: 'America/Lima', label: 'Lima (Peru)' },
    { id: 'America/Santiago', label: 'Santiago (Chile)' },
  ], []);

  const [selectedTimezone, setSelectedTimezone] = useState<string>(() => {
    try {
      return window.localStorage.getItem('ethlab_selected_timezone_v1') || 'local';
    } catch {
      return 'local';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('ethlab_selected_timezone_v1', selectedTimezone);
    } catch {
      // ignore storage errors
    }
  }, [selectedTimezone]);
  useEffect(() => {
    const prefs = readChartVisPrefs(chartVisStorageKey);
    hydratedChartVisKeyRef.current = chartVisStorageKey;
    setShowVolume(prefs.showVolume);
    setShowIndicators(prefs.showIndicators);
    setShowMarkers(prefs.showMarkers);
    setShowForexSessions(prefs.showForexSessions);
  }, [chartVisStorageKey, readChartVisPrefs]);

  useEffect(() => {
    if (hydratedChartVisKeyRef.current !== chartVisStorageKey) return;
    try {
      window.localStorage.setItem(
        chartVisStorageKey,
        JSON.stringify({
          showVolume,
          showIndicators,
          showMarkers,
          showForexSessions,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [chartVisStorageKey, showVolume, showIndicators, showMarkers, showForexSessions]);

  useEffect(() => {
    const loaded = loadChartStyle(scopeKey);
    hydratedChartStyleScopeRef.current = scopeKey;
    setChartStyle(loaded);
  }, [scopeKey]);

  useEffect(() => {
    if (hydratedChartStyleScopeRef.current !== scopeKey) return;
    saveChartStyle(scopeKey, chartStyle);
  }, [scopeKey, chartStyle]);

  const isFeatureVip = useCallback(
    (featureId: SiteFeatureId): boolean => {
      const gate = accessStatus?.featureGates?.[featureId];
      if (gate === 'vip' || gate === 'free') {
        return gate === 'vip';
      }
      return (
        featureId === 'deep_history_3m' ||
        featureId === 'range_backtest' ||
        featureId === 'dex_trending' ||
        featureId === 'unlimited_scripts' ||
        featureId === 'strategy_optimizer' ||
        featureId === 'multi_chart_pro'
      );
    },
    [accessStatus?.featureGates]
  );

  // Periodically sync site feature gates & chat menu toggle (so timed VIP/Free changes take effect smoothly)
  useEffect(() => {
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshAccessStatus();
      }
    };
    const interval = window.setInterval(syncWhenVisible, 60_000);
    document.addEventListener('visibilitychange', syncWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [refreshAccessStatus]);

  // Immediately close Chat Room modal if Admin disables the Chat Room menu globally (except guest direct support)
  useEffect(() => {
    if (!chatMenuEnabled && isChatModalOpen && !chatGuestSupportMode) {
      setIsChatModalOpen(false);
    }
  }, [chatMenuEnabled, isChatModalOpen, chatGuestSupportMode]);

  useEffect(() => {
    if (isGuest) {
      setIsSearchOpen(false);
      setIsTrendingOpen(false);
      setBacktestMode('chart');
    }
    if (isFeatureVip('deep_history_3m') && (isGuest || !hasPremiumAccess) && historyLimit > 300000) {
      setHistoryLimit(300000);
    }
  }, [isGuest, hasPremiumAccess, historyLimit, isFeatureVip]);

  // Sub-minute second candles (1s-45s) are supported on crypto CEX pairs; auto-fallback to 1m on DEX/Forex
  useEffect(() => {
    if (activePair.marketType !== 'cex' && timeframe.endsWith('s')) {
      setTimeframe('1m');
    }
  }, [activePair.marketType, timeframe]);

  const requireFeatureAccess = useCallback(
    (featureId: SiteFeatureId, featureLabel: string): boolean => {
      if (!isFeatureVip(featureId)) return true;
      if (hasPremiumAccess) return true;
      setUpgradePromptFeature(featureLabel);
      return false;
    },
    [isFeatureVip, hasPremiumAccess]
  );

  // Multi-Chart Simultaneous Workspace (1 & 2 Free; 4, 8 & 16 VIP — click any pane to bind all controls, Pine, settings & reports)
  const [multiChartLayout, setMultiChartLayout] = useState<ChartGridLayout>(1);
  const [activePaneIndex, setActivePaneIndex] = useState<number>(0);
  const [zoomedPaneIndex, setZoomedPaneIndex] = useState<number | null>(null);
  const [multiPanes, setMultiPanes] = useState<ChartPaneConfig[]>(() =>
    ensureSixteenPanes([], {
      pair: activePair,
      timeframe,
      historyLimit,
      script,
      appliedScript,
      activePresetId,
      activeSavedScriptId,
      activeCatalogScriptId,
      settings,
      activeIndicators,
      showVolume,
      showIndicators,
      showMarkers,
      showForexSessions,
      chartStyle,
      selectedTimezone,
    })
  );
  const multiPanesRef = useRef<ChartPaneConfig[]>(multiPanes);
  multiPanesRef.current = multiPanes;
  const hydratedMultiScopeRef = useRef<string | null>(null);
  const isSwitchingPaneRef = useRef<boolean>(false);

  // Hydrate saved multi-chart layout & panes when account scope changes
  useEffect(() => {
    if (!authReady) return;
    hydratedMultiScopeRef.current = null;
    const loaded = loadMultiChartWorkspace(scopeKey, {
      pair: activePair,
      timeframe,
      historyLimit,
      script,
      appliedScript,
      activePresetId,
      activeSavedScriptId,
      activeCatalogScriptId,
      settings,
      activeIndicators,
      showVolume,
      showIndicators,
      showMarkers,
      showForexSessions,
      chartStyle,
      selectedTimezone,
    });
    const safeLayout: ChartGridLayout =
      loaded.layout > 2 && isFeatureVip('multi_chart_pro') && !hasPremiumAccess
        ? 2
        : loaded.layout;
    const safeIdx = Math.max(0, Math.min(safeLayout - 1, loaded.activePaneIndex));
    setMultiPanes(loaded.panes);
    setMultiChartLayout(safeLayout);
    setActivePaneIndex(safeIdx);
    setZoomedPaneIndex(null);
    hydratedMultiScopeRef.current = scopeKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, scopeKey]);

  // Enforce VIP cap (>2 charts) if user loses premium access
  useEffect(() => {
    if (multiChartLayout > 2 && isFeatureVip('multi_chart_pro') && !hasPremiumAccess) {
      setMultiChartLayout(2);
      setZoomedPaneIndex(null);
      if (activePaneIndex >= 2) {
        setActivePaneIndex(0);
      }
    }
  }, [multiChartLayout, activePaneIndex, isFeatureVip, hasPremiumAccess]);

  // Keep active pane's snapshot synchronized with all master workspace controls & persist to localStorage
  useEffect(() => {
    if (hydratedMultiScopeRef.current !== scopeKey || isSwitchingPaneRef.current) return;
    setMultiPanes((prev) => {
      const next = prev.slice();
      const idx = Math.max(0, Math.min(next.length - 1, activePaneIndex));
      const updatedPane: ChartPaneConfig = {
        index: idx,
        pair: activePair,
        timeframe,
        historyLimit,
        script,
        appliedScript,
        activePresetId,
        activeSavedScriptId,
        activeCatalogScriptId,
        settings,
        activeIndicators,
        showVolume,
        showIndicators,
        showMarkers,
        showForexSessions,
        chartStyle,
        selectedTimezone,
      };
      next[idx] = updatedPane;
      saveMultiChartWorkspace(scopeKey, {
        layout: multiChartLayout,
        activePaneIndex: idx,
        panes: next,
      });
      return next;
    });
  }, [
    scopeKey,
    multiChartLayout,
    activePaneIndex,
    activePair,
    timeframe,
    historyLimit,
    script,
    appliedScript,
    activePresetId,
    activeSavedScriptId,
    activeCatalogScriptId,
    settings,
    activeIndicators,
    showVolume,
    showIndicators,
    showMarkers,
    showForexSessions,
    chartStyle,
    selectedTimezone,
  ]);

  // Seed active pane's loaded candles into shared multi-chart cache for instant zero-flicker pane switching
  useEffect(() => {
    if (candles.length > 0) {
      seedCachedPaneCandles(activePair, timeframe, candles, dataSource);
    }
  }, [candles, activePair, timeframe, dataSource]);

  const handleSelectMultiPane = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= multiPanesRef.current.length) return;
      if (targetIndex === activePaneIndex) return;

      // Snapshot outgoing active pane + seed its candles into shared cache
      if (candles.length > 0) {
        seedCachedPaneCandles(activePair, timeframe, candles, dataSource);
      }
      const outgoingSnapshot: ChartPaneConfig = {
        index: activePaneIndex,
        pair: activePair,
        timeframe,
        historyLimit,
        script,
        appliedScript,
        activePresetId,
        activeSavedScriptId,
        activeCatalogScriptId,
        settings,
        activeIndicators,
        showVolume,
        showIndicators,
        showMarkers,
        showForexSessions,
        chartStyle,
        selectedTimezone,
      };
      const nextPanes = multiPanesRef.current.slice();
      nextPanes[activePaneIndex] = outgoingSnapshot;
      const targetPane = nextPanes[targetIndex];
      if (!targetPane) return;

      isSwitchingPaneRef.current = true;
      setMultiPanes(nextPanes);
      setActivePaneIndex(targetIndex);

      // Immediately pre-seed cached candles for target pane so chart & bottom Equity Curve switch instantaneously
      const cachedTarget = getCachedPaneCandles(targetPane.pair, targetPane.timeframe);
      if (cachedTarget && cachedTarget.candles.length > 0) {
        setCandles(cachedTarget.candles);
      }

      setActivePair(targetPane.pair);
      setTimeframe(targetPane.timeframe);
      setHistoryLimit(targetPane.historyLimit);
      setScript(targetPane.script);
      setAppliedScript(targetPane.appliedScript);
      setActivePresetId(targetPane.activePresetId);
      setActiveSavedScriptId(targetPane.activeSavedScriptId);
      setActiveCatalogScriptId(targetPane.activeCatalogScriptId);
      setSettings(targetPane.settings);
      setActiveIndicators(targetPane.activeIndicators);
      setShowVolume(targetPane.showVolume);
      setShowIndicators(targetPane.showIndicators);
      setShowMarkers(targetPane.showMarkers);
      setShowForexSessions(targetPane.showForexSessions);
      setChartStyle(targetPane.chartStyle);
      setSelectedTimezone(targetPane.selectedTimezone);
      setLiveStrategyError(null);
      setLiveStrategyPreviewPlots(null);
      setRangeOutput(null);
      setReplayActive(false);

      saveMultiChartWorkspace(scopeKey, {
        layout: multiChartLayout,
        activePaneIndex: targetIndex,
        panes: nextPanes,
      });

      window.setTimeout(() => {
        isSwitchingPaneRef.current = false;
      }, 0);
    },
    [
      activePaneIndex,
      candles,
      activePair,
      timeframe,
      dataSource,
      historyLimit,
      script,
      appliedScript,
      activePresetId,
      activeSavedScriptId,
      activeCatalogScriptId,
      settings,
      activeIndicators,
      showVolume,
      showIndicators,
      showMarkers,
      showForexSessions,
      chartStyle,
      selectedTimezone,
      scopeKey,
      multiChartLayout,
    ]
  );

  const handleSelectMultiLayout = useCallback(
    (nextLayout: ChartGridLayout) => {
      if (
        nextLayout > 2 &&
        !requireFeatureAccess(
          'multi_chart_pro',
          'چیدمان چندچارته پیشرفته (۴، ۸ و ۱۶ چارت همزمان VIP)'
        )
      ) {
        return;
      }
      setZoomedPaneIndex(null);
      setMultiChartLayout(nextLayout);
      if (activePaneIndex >= nextLayout) {
        handleSelectMultiPane(0);
      }
    },
    [requireFeatureAccess, activePaneIndex, handleSelectMultiPane]
  );

  const handleSyncStrategyToAllPanes = useCallback(() => {
    setMultiPanes((prev) => {
      const next = prev.map((p, idx) =>
        idx < multiChartLayout
          ? {
              ...p,
              script,
              appliedScript,
              activePresetId,
              activeSavedScriptId,
              activeCatalogScriptId,
              settings: { ...settings },
            }
          : p
      );
      saveMultiChartWorkspace(scopeKey, {
        layout: multiChartLayout,
        activePaneIndex,
        panes: next,
      });
      return next;
    });
  }, [
    multiChartLayout,
    script,
    appliedScript,
    activePresetId,
    activeSavedScriptId,
    activeCatalogScriptId,
    settings,
    scopeKey,
    activePaneIndex,
  ]);

  const handleSyncTimeframeToAllPanes = useCallback(() => {
    setMultiPanes((prev) => {
      const next = prev.map((p, idx) => (idx < multiChartLayout ? { ...p, timeframe } : p));
      saveMultiChartWorkspace(scopeKey, {
        layout: multiChartLayout,
        activePaneIndex,
        panes: next,
      });
      return next;
    });
  }, [multiChartLayout, timeframe, scopeKey, activePaneIndex]);

  const handleSyncStyleToAllPanes = useCallback(() => {
    setMultiPanes((prev) => {
      const next = prev.map((p, idx) =>
        idx < multiChartLayout
          ? {
              ...p,
              chartStyle: { ...chartStyle },
              showVolume,
              showIndicators,
              showMarkers,
              showForexSessions,
            }
          : p
      );
      saveMultiChartWorkspace(scopeKey, {
        layout: multiChartLayout,
        activePaneIndex,
        panes: next,
      });
      return next;
    });
  }, [
    multiChartLayout,
    chartStyle,
    showVolume,
    showIndicators,
    showMarkers,
    showForexSessions,
    scopeKey,
    activePaneIndex,
  ]);

  // Hydrate isolated per-Gmail (or guest) local storage immediately when active account changes
  useEffect(() => {
    if (!authReady) return;
    hydratedScopeRef.current = null;
    cloudWorkspaceExistsRef.current = false;
    lastCloudWorkspaceJsonRef.current = '';
    serverHydratedScopeRef.current = null;
    lastServerWorkspaceJsonRef.current = '';
    setServerDrawingsByPair(null);
    setSaveError(null);

    const localScripts = readLocalScripts(scopeKey);
    const localWs = readLocalWorkspace(scopeKey, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS);
    setSavedScripts(localScripts);
    setGuestScriptsSnapshot(readLocalScripts('guest'));

    if (localWs) {
      setActivePair(localWs.activePair);
      setTimeframe(localWs.timeframe);
      setSettings(localWs.settings);
      setScript(localWs.draftScript);
      setAppliedScript(localWs.draftScript);
      const validSavedId =
        localWs.activeScriptId && localScripts.some((s) => s.id === localWs.activeScriptId)
          ? localWs.activeScriptId
          : null;
      setActiveSavedScriptId(validSavedId);
    } else if (scopeKey !== 'guest') {
      // Fresh Gmail account with no local cache yet: start cleanly isolated from guest/other Gmails
      setActivePair(DEFAULT_MARKET_PAIR);
      setTimeframe('15m');
      setSettings(DEFAULT_SETTINGS);
      setScript(STRATEGY_PRESETS[0].code);
      setAppliedScript(STRATEGY_PRESETS[0].code);
      setActiveSavedScriptId(null);
      setActivePresetId(STRATEGY_PRESETS[0].id);
    }

    hydratedScopeRef.current = scopeKey;
  }, [authReady, scopeKey]);

  // Load full per-account bundle from server disk when signed into a built-in server Gmail account
  useEffect(() => {
    if (!authReady || authMode !== 'server' || !serverUser?.id) return;
    let cancelled = false;
    const expectedScope = scopeKey;

    apiGetUserData()
      .then((bundle) => {
        if (cancelled) return;
        setSavedScripts(bundle.scripts);
        writeLocalScripts(expectedScope, bundle.scripts);
        setServerDrawingsByPair(bundle.drawings);
        if (Array.isArray(bundle.profiles) && bundle.profiles.length > 0) {
          const restored = sanitizeWorkspaceProfilesList(
            bundle.profiles,
            STRATEGY_PRESETS[0].code,
            DEFAULT_SETTINGS
          );
          if (restored.length > 0) {
            setWorkspaceProfiles((prev) => {
              const merged = mergeProfilesLists(prev, restored);
              writeLocalProfiles(expectedScope, merged);
              return merged;
            });
          }
        }

        if (bundle.workspace) {
          const validTf = (
            ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'] as Timeframe[]
          ).includes(bundle.workspace.timeframe as Timeframe)
            ? (bundle.workspace.timeframe as Timeframe)
            : '15m';
          const cleanWs = {
            activeScriptId:
              typeof bundle.workspace.activeScriptId === 'string'
                ? bundle.workspace.activeScriptId.slice(0, 128)
                : '',
            draftScript:
              typeof bundle.workspace.draftScript === 'string' && bundle.workspace.draftScript.length > 0
                ? sanitizeScriptCode(bundle.workspace.draftScript)
                : STRATEGY_PRESETS[0].code,
            timeframe: validTf,
            settings: sanitizeSettings(bundle.workspace.settings, DEFAULT_SETTINGS),
            activePair: sanitizeActivePair(bundle.workspace.activePair),
            updatedAtMs:
              typeof bundle.workspace.updatedAtMs === 'number'
                ? bundle.workspace.updatedAtMs
                : Date.now(),
          };
          setActivePair(cleanWs.activePair);
          setTimeframe(cleanWs.timeframe);
          setSettings(cleanWs.settings);
          setScript(cleanWs.draftScript);
          setAppliedScript(cleanWs.draftScript);
          setActiveSavedScriptId(cleanWs.activeScriptId || null);
          writeLocalWorkspace(expectedScope, cleanWs);
          lastServerWorkspaceJsonRef.current = JSON.stringify({
            activeScriptId: cleanWs.activeScriptId,
            draftScript: cleanWs.draftScript,
            timeframe: cleanWs.timeframe,
            settings: cleanWs.settings,
            activePair: cleanWs.activePair,
          });
        }
        serverHydratedScopeRef.current = expectedScope;
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Server user data load error:', err);
        setSaveError('خطا در دریافت اطلاعات ذخیره شده از سرور.');
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, authMode, serverUser?.id, scopeKey]);

  // Subscribe to per-Gmail cloud Pine Scripts & load cloud workspace once Firebase profile is ready
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || authMode !== 'firebase' || !uid || !profileReady) return;
    let cancelled = false;

    const unsubscribe = subscribeCloudPineScripts(
      uid,
      (cloudScripts) => {
        if (cancelled) return;
        setSavedScripts(cloudScripts);
        writeLocalScripts(uid, cloudScripts);
      },
      (err) => {
        if (cancelled) return;
        console.error('Cloud scripts sync error:', err);
        setSaveError('خطا در همگام‌سازی استراتژی‌ها با کلود گوگل.');
      }
    );

    loadCloudWorkspace(uid, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS)
      .then(({ workspace, exists }) => {
        if (cancelled) return;
        cloudWorkspaceExistsRef.current = exists;
        if (workspace) {
          const localWs = readLocalWorkspace(uid, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS);
          if (!localWs || workspace.updatedAtMs >= localWs.updatedAtMs) {
            setActivePair(workspace.activePair);
            setTimeframe(workspace.timeframe);
            setSettings(workspace.settings);
            setScript(workspace.draftScript);
            setAppliedScript(workspace.draftScript);
            setActiveSavedScriptId(workspace.activeScriptId || null);
            writeLocalWorkspace(uid, workspace);
          }
          lastCloudWorkspaceJsonRef.current = JSON.stringify({
            activeScriptId: workspace.activeScriptId,
            draftScript: workspace.draftScript,
            timeframe: workspace.timeframe,
            settings: workspace.settings,
            activePair: workspace.activePair,
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Cloud workspace load error:', err);
      });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, authMode, user?.uid, profileReady]);

  // Save per-account workspace locally immediately + debounced sync to Server or Firestore (2s, no no-op writes)
  useEffect(() => {
    if (!authReady || hydratedScopeRef.current !== scopeKey) return;

    const cleanPair = sanitizeActivePair(activePair);
    const cleanSettings = sanitizeSettings(settings, DEFAULT_SETTINGS);
    const cleanDraft = sanitizeScriptCode(script);
    const cleanActiveScriptId = activeSavedScriptId || '';

    writeLocalWorkspace(scopeKey, {
      activeScriptId: cleanActiveScriptId,
      draftScript: cleanDraft,
      timeframe,
      settings: cleanSettings,
      activePair: cleanPair,
      updatedAtMs: Date.now(),
    });

    const payload = {
      activeScriptId: cleanActiveScriptId,
      draftScript: cleanDraft,
      timeframe,
      settings: cleanSettings,
      activePair: cleanPair,
      language: lang,
    };
    const serialized = JSON.stringify(payload);

    if (authMode === 'server' && serverUser?.id) {
      if (serverHydratedScopeRef.current !== scopeKey) return;
      if (serialized === lastServerWorkspaceJsonRef.current) return;

      const timer = window.setTimeout(() => {
        apiSaveServerWorkspace(payload)
          .then(() => {
            lastServerWorkspaceJsonRef.current = serialized;
          })
          .catch((err) => {
            console.error('Server workspace sync error:', err);
          });
      }, 2000);
      return () => window.clearTimeout(timer);
    }

    const uid = user?.uid;
    if (authMode !== 'firebase' || !uid || !profileReady) return;
    if (serialized === lastCloudWorkspaceJsonRef.current) return;

    const timer = window.setTimeout(() => {
      saveCloudWorkspace(uid, payload, DEFAULT_SETTINGS, cloudWorkspaceExistsRef.current)
        .then((nowExists) => {
          cloudWorkspaceExistsRef.current = nowExists;
          lastCloudWorkspaceJsonRef.current = serialized;
        })
        .catch((err) => {
          console.error('Cloud workspace sync error:', err);
        });
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    authMode,
    scopeKey,
    serverUser?.id,
    user?.uid,
    profileReady,
    script,
    settings,
    activePair,
    timeframe,
    activeSavedScriptId,
  ]);

  // Ctrl+K / Cmd+K opens coin & smart contract search (disabled for guests)
  useEffect(() => {
    if (isGuest) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isGuest]);

  // Sync & fetch up to 300,000 candles (open) or 3,000,000 candles (VIP) for CEX pairs or on-chain OHLCV for DEX pools
  const fetchHistory = useCallback(
    (pair: MarketPair, tf: Timeframe, limit: number) => {
      activeSyncRef.current?.close();
      activeSyncRef.current = null;
      activeSyncAbortRef.current?.abort();
      activeSyncAbortRef.current = null;

      const myGen = ++fetchGenRef.current;
      const marketQs = buildMarketQuery(pair);
      const isSubMin = tf.endsWith('s');
      const effectiveLimit =
        pair.marketType === 'dex'
          ? Math.min(limit, 10_000)
          : pair.marketType === 'forex' || pair.marketType === 'mexc_futures'
            ? Math.min(limit, 300_000)
            : isSubMin
              ? Math.min(limit, 1500)
              : limit;
      const isDeepVip = !isSubMin && pair.marketType === 'cex' && effectiveLimit > 300000;

      setIsLoading(true);
      setError(null);
      setLatestTick(null);
      setDeepHistoryMeta(null);
      const isTsEvmChain = Boolean(
        pair.chainId &&
          ['ethereum', 'bsc', 'base', 'arbitrum', 'polygon', 'avalanche', 'berachain', 'unichain'].includes(
            pair.chainId
          )
      );
      setSyncProgress({
        loaded: 0,
        target: effectiveLimit,
        pct: 2,
        source:
          pair.marketType === 'dex'
            ? isTsEvmChain
              ? `TradingStrategy.ai (${pair.chainLabel ?? pair.chainId ?? 'DEX'})`
              : `GeckoTerminal (${pair.chainLabel ?? pair.chainId ?? 'DEX'})`
            : pair.marketType === 'forex'
            ? pair.forexSource || 'Forex / OANDA'
            : pair.marketType === 'mexc_futures'
            ? 'MEXC Futures'
            : isDeepVip
            ? 'Binance Vision Archive (VIP 3M)'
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

      if (isDeepVip) {
        const controller = new AbortController();
        activeSyncAbortRef.current = controller;

        void (async () => {
          try {
            const headers = await buildPremiumFetchHeaders(connectedWallet?.address);
            const syncRes = await fetch(
              `/api/sync-history?${marketQs}&interval=${tf}&limit=${effectiveLimit}`,
              {
                method: 'GET',
                credentials: 'include',
                headers,
                signal: controller.signal,
              }
            );
            if (myGen !== fetchGenRef.current) return;
            if (!syncRes.ok || !syncRes.body) {
              const errBody = await syncRes.json().catch(() => ({} as { error?: string }));
              throw new Error(errBody.error || `HTTP ${syncRes.status}`);
            }

            const reader = syncRes.body.getReader();
            const decoder = new TextDecoder();
            let sseBuf = '';
            let doneSource = 'Binance Vision Archive (VIP 3M)';

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (myGen !== fetchGenRef.current) {
                reader.cancel().catch(() => undefined);
                return;
              }
              sseBuf += decoder.decode(value, { stream: true });
              const lines = sseBuf.split('\n');
              sseBuf = lines.pop() ?? '';
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload) continue;
                const msg = JSON.parse(payload) as {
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
                    source: msg.source ?? doneSource,
                    fromCache: Boolean(msg.fromCache),
                  });
                } else if (msg.type === 'done') {
                  if (msg.source) doneSource = msg.source;
                } else if (msg.type === 'error') {
                  throw new Error(msg.message || 'خطا در همگام‌سازی کندل‌های ۳ میلیونی');
                }
              }
            }

            if (myGen !== fetchGenRef.current) return;
            const windowSize = 50_000;
            const binRes = await fetch(
              `/api/klines-bin?${marketQs}&interval=${tf}&limit=${effectiveLimit}&window=${windowSize}`,
              {
                method: 'GET',
                credentials: 'include',
                headers,
                signal: controller.signal,
              }
            );
            if (myGen !== fetchGenRef.current) return;
            if (!binRes.ok) {
              const errBody = await binRes.json().catch(() => ({} as { error?: string }));
              throw new Error(errBody.error || `HTTP ${binRes.status}`);
            }
            const srcHeader = binRes.headers.get('X-Data-Source') || doneSource;
            const totalCandlesHeader = Number(binRes.headers.get('X-Total-Candles')) || 0;
            const windowOffsetHeader = Number(binRes.headers.get('X-Window-Offset')) || 0;
            const buf = await binRes.arrayBuffer();
            if (myGen !== fetchGenRef.current) return;

            const decoded = decodeBinaryCandles(buf);
            setCandles(decoded);
            setDataSource(srcHeader);
            if (totalCandlesHeader > decoded.length) {
              setDeepHistoryMeta({
                totalCount: totalCandlesHeader,
                windowOffset: windowOffsetHeader,
                windowSize,
                isPaging: false,
              });
            } else {
              setDeepHistoryMeta(null);
            }
            setSyncProgress(null);
            setIsLoading(false);
          } catch (err) {
            if (controller.signal.aborted || myGen !== fetchGenRef.current) return;
            setError(err instanceof Error ? err.message : 'خطا در دریافت تاریخچه ۳ میلیونی');
            setSyncProgress(null);
            setIsLoading(false);
          }
        })();
        return;
      }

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
    },
    [connectedWallet?.address]
  );

  const handleShiftDeepWindow = useCallback(
    (nextOffset: number) => {
      if (!deepHistoryMeta || deepHistoryMeta.isPaging) return;
      const myGen = fetchGenRef.current;
      const marketQs = buildMarketQuery(activePair);
      const winSize = deepHistoryMeta.windowSize;
      setDeepHistoryMeta((prev) => (prev ? { ...prev, isPaging: true } : null));

      void (async () => {
        try {
          const headers = await buildPremiumFetchHeaders(connectedWallet?.address);
          const binRes = await fetch(
            `/api/klines-bin?${marketQs}&interval=${timeframe}&limit=${historyLimit}&window=${winSize}&offset=${Math.max(0, Math.floor(nextOffset))}`,
            {
              method: 'GET',
              credentials: 'include',
              headers,
            }
          );
          if (myGen !== fetchGenRef.current) return;
          if (!binRes.ok) throw new Error(`HTTP ${binRes.status}`);
          const totalCandlesHeader = Number(binRes.headers.get('X-Total-Candles')) || deepHistoryMeta.totalCount;
          const windowOffsetHeader = Number(binRes.headers.get('X-Window-Offset')) || 0;
          const buf = await binRes.arrayBuffer();
          if (myGen !== fetchGenRef.current) return;
          const decoded = decodeBinaryCandles(buf);
          setCandles(decoded);
          setDeepHistoryMeta({
            totalCount: totalCandlesHeader,
            windowOffset: windowOffsetHeader,
            windowSize: winSize,
            isPaging: false,
          });
        } catch {
          if (myGen === fetchGenRef.current) {
            setDeepHistoryMeta((prev) => (prev ? { ...prev, isPaging: false } : null));
          }
        }
      })();
    },
    [deepHistoryMeta, activePair, timeframe, historyLimit, connectedWallet?.address]
  );

  useEffect(() => {
    fetchHistory(activePair, timeframe, historyLimit);
    return () => {
      activeSyncRef.current?.close();
      activeSyncAbortRef.current?.abort();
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
            const incomingList = msg.candles;
            setLatestTick(incomingList[incomingList.length - 1]);
            // Keep live candles and live volume synchronized in state across candle rollovers
            setCandles((prev) => {
              if (prev.length === 0) return prev;
              let next = prev;
              let mutated = false;
              for (const incoming of incomingList) {
                if (!incoming || !Number.isFinite(incoming.time) || !Number.isFinite(incoming.close)) continue;
                const lastIdx = next.length - 1;
                const lastBar = next[lastIdx];
                if (incoming.time === lastBar.time) {
                  const nextVol = incoming.volume > 0 ? incoming.volume : lastBar.volume;
                  if (
                    lastBar.open !== incoming.open ||
                    lastBar.high !== incoming.high ||
                    lastBar.low !== incoming.low ||
                    lastBar.close !== incoming.close ||
                    lastBar.volume !== nextVol
                  ) {
                    if (!mutated) {
                      next = prev.slice();
                      mutated = true;
                    }
                    next[lastIdx] = {
                      ...incoming,
                      volume: nextVol,
                    };
                  }
                } else if (incoming.time > lastBar.time) {
                  if (!mutated) {
                    next = prev.slice();
                    mutated = true;
                  }
                  next.push(incoming);
                } else if (lastIdx >= 1 && incoming.time === next[lastIdx - 1].time) {
                  const prevBar = next[lastIdx - 1];
                  const nextVol = incoming.volume > 0 ? incoming.volume : prevBar.volume;
                  if (
                    prevBar.open !== incoming.open ||
                    prevBar.high !== incoming.high ||
                    prevBar.low !== incoming.low ||
                    prevBar.close !== incoming.close ||
                    prevBar.volume !== nextVol
                  ) {
                    if (!mutated) {
                      next = prev.slice();
                      mutated = true;
                    }
                    next[lastIdx - 1] = {
                      ...incoming,
                      volume: nextVol,
                    };
                  }
                }
              }
              return mutated ? next : prev;
            });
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

  // Reset Bar Replay when switching pair or timeframe
  useEffect(() => {
    setReplayActive(false);
    setReplayMode('picking');
    setReplayIndex(0);
  }, [activePair.id, timeframe]);

  // Clamp replayIndex when candles array changes
  useEffect(() => {
    if (!replayActive || candles.length === 0) return;
    setReplayIndex((prev) => {
      if (prev <= 0) return Math.min(candles.length, Math.max(30, Math.floor(candles.length * 0.65)));
      return Math.min(prev, candles.length);
    });
  }, [replayActive, candles.length]);

  // Bar Replay playback timer
  useEffect(() => {
    if (!replayActive || replayMode !== 'playing' || candles.length === 0) return;
    const delayMs = Math.max(80, Math.round(900 / Math.max(0.25, replaySpeed)));
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        const next = prev + 1;
        if (next >= candles.length) {
          setReplayMode('paused');
          return candles.length;
        }
        return next;
      });
    }, delayMs);
    return () => window.clearInterval(timer);
  }, [replayActive, replayMode, replaySpeed, candles.length]);

  // Candles displayed on chart & evaluated in live chart backtest (sliced during Bar Replay)
  const displayedCandles = useMemo(() => {
    if (!replayActive || replayMode === 'picking' || replayIndex <= 0) return candles;
    const end = Math.max(1, Math.min(candles.length, replayIndex));
    return candles.slice(0, end);
  }, [candles, replayActive, replayMode, replayIndex]);

  const handleToggleBarReplay = useCallback(() => {
    if (!replayActive && !requireFeatureAccess('bar_replay', 'بکتست کندل لایو (Bar Replay)')) {
      return;
    }
    setReplayActive((wasActive) => {
      if (wasActive) {
        setReplayMode('picking');
        return false;
      }
      const defaultIdx = Math.min(candles.length, Math.max(30, Math.floor(candles.length * 0.65)));
      setReplayIndex(defaultIdx);
      setReplayMode('picking');
      return true;
    });
  }, [candles.length, replayActive, requireFeatureAccess]);

  const replayControl = useMemo<BarReplayControl | null>(() => {
    if (!replayActive) return null;
    const total = candles.length;
    const safeIdx = total === 0 ? 0 : Math.max(1, Math.min(total, replayIndex || total));
    const currentBarTime = displayedCandles[displayedCandles.length - 1]?.time ?? null;
    const minStartIdx = Math.min(total, 30);

    return {
      active: true,
      mode: replayMode,
      currentIndex: safeIdx,
      totalBars: total,
      currentBarTime,
      speed: replaySpeed,
      onPickStartMode: () => setReplayMode('picking'),
      onSelectBarTime: (barTime: number) => {
        if (candles.length === 0) return;
        let closestIdx = minStartIdx;
        let bestDiff = Infinity;
        for (let i = 0; i < candles.length; i++) {
          const d = Math.abs(candles[i].time - barTime);
          if (d < bestDiff) {
            bestDiff = d;
            closestIdx = i + 1;
          }
        }
        setReplayIndex(Math.max(minStartIdx, Math.min(candles.length, closestIdx)));
        setReplayMode('paused');
      },
      onTogglePlay: () => {
        if (candles.length === 0) return;
        if (replayMode === 'playing') {
          setReplayMode('paused');
        } else {
          setReplayIndex((prev) => {
            if (prev <= 0 || prev >= candles.length) {
              return Math.min(candles.length, Math.max(minStartIdx, Math.floor(candles.length * 0.65)));
            }
            return prev;
          });
          setReplayMode('playing');
        }
      },
      onStepForward: () => {
        if (candles.length === 0) return;
        setReplayMode('paused');
        setReplayIndex((prev) => Math.min(candles.length, (prev <= 0 ? minStartIdx : prev) + 1));
      },
      onStepBack: () => {
        if (candles.length === 0) return;
        setReplayMode('paused');
        setReplayIndex((prev) => Math.max(minStartIdx, (prev <= 0 ? candles.length : prev) - 1));
      },
      onChangeSpeed: (speed: number) => setReplaySpeed(speed),
      onSeekIndex: (idx: number) => {
        if (candles.length === 0) return;
        setReplayMode('paused');
        setReplayIndex(Math.max(minStartIdx, Math.min(candles.length, Math.round(idx))));
      },
      onExitReplay: () => {
        setReplayActive(false);
        setReplayMode('picking');
      },
    };
  }, [replayActive, replayMode, replayIndex, replaySpeed, candles, displayedCandles]);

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

  const activeHistorySpan = Math.max(
    displayedCandles.length,
    deepHistoryMeta?.totalCount ?? 0,
    historyLimit
  );
  const isLiveBacktestMode =
    backtestMode === 'chart' && activeHistorySpan <= LIVE_BACKTEST_MAX_CANDLES;
  const hasPendingBacktest = script !== appliedScript;

  // Live strategy editing:
  // - Chart mode (all depths up to 3M): live chart overlays/markers update immediately on visible window;
  //   for deep histories (>50K window, e.g. 3,000,000 candles), the full backtest also runs live on the server.
  useEffect(() => {
    if (script === appliedScript) {
      setLiveStrategyError(null);
      setLiveStrategyPreviewPlots(null);
      return;
    }
    if (displayedCandles.length < 30) return;

    const timer = window.setTimeout(() => {
      if (isLiveBacktestMode) {
        const nextRes = runPineBacktest(script, displayedCandles, settings);
        if (nextRes.error) {
          setLiveStrategyError(nextRes.error);
          return;
        }
        lastLiveEvalRef.current = { script, candles: displayedCandles, settings, result: nextRes };
        setLiveStrategyError(null);
        setLiveStrategyPreviewPlots(null);
        setAppliedScript(script);
      } else if (backtestMode === 'chart') {
        const preview = evaluatePineIndicatorScript(script, displayedCandles);
        if (preview.error) {
          setLiveStrategyError(preview.error);
          return;
        }
        setLiveStrategyError(null);
        setLiveStrategyPreviewPlots(
          preview.series.map((s) => ({
            title: s.label,
            color: s.color,
            isOverlay: preview.isOverlay !== false,
            values: s.values,
          }))
        );
      } else {
        setLiveStrategyError(null);
      }
    }, 140);

    return () => window.clearTimeout(timer);
  }, [script, appliedScript, displayedCandles, settings, isLiveBacktestMode, backtestMode]);

  // Local chart backtest (runs on displayedCandles for live markers, SL/TP/Trailing Stop lines & Bar Replay)
  const chartBacktestResult = useMemo(() => {
    if (displayedCandles.length < 30) return null;
    if (
      lastLiveEvalRef.current &&
      lastLiveEvalRef.current.script === appliedScript &&
      lastLiveEvalRef.current.candles === displayedCandles &&
      lastLiveEvalRef.current.settings === settings
    ) {
      return lastLiveEvalRef.current.result;
    }
    return runPineBacktest(appliedScript, displayedCandles, settings);
  }, [appliedScript, displayedCandles, settings]);

  // Attach compact trade number (#1, #2, ...) to every signal marker on the chart without touching strategy logic
  const numberedChartMarkers = useMemo(() => {
    const rawMarkers = chartBacktestResult?.markers;
    if (!rawMarkers || rawMarkers.length === 0) return [];
    const trades = chartBacktestResult?.trades ?? [];
    const entryQueue = new Map<string, number[]>();
    const exitQueue = new Map<string, number[]>();
    let maxTradeId = 0;

    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      if (t.id > maxTradeId) maxTradeId = t.id;
      const eKey = `${t.entryTime}:${t.direction}`;
      const eArr = entryQueue.get(eKey);
      if (eArr) eArr.push(t.id);
      else entryQueue.set(eKey, [t.id]);

      const xKey = `${t.exitTime}:${t.direction}`;
      const xArr = exitQueue.get(xKey);
      if (xArr) xArr.push(t.id);
      else exitQueue.set(xKey, [t.id]);
    }

    const openTradeId = maxTradeId + 1;
    const liveEntryTime = chartBacktestResult?.liveRiskLevels?.entryTime ?? null;
    const liveEntryDir = chartBacktestResult?.liveRiskLevels?.direction ?? null;

    return rawMarkers.map((m) => {
      let kind:
        | 'longEntry'
        | 'shortEntry'
        | 'takeProfit'
        | 'stopLoss'
        | 'trailingStop'
        | 'liquidation'
        | 'signalExit' = 'signalExit';
      let tradeId: number | undefined;
      if (m.shape === 'arrowUp' || m.shape === 'arrowDown') {
        const dir = m.shape === 'arrowUp' ? 'long' : 'short';
        kind = dir === 'long' ? 'longEntry' : 'shortEntry';
        const q = entryQueue.get(`${m.time}:${dir}`);
        if (q && q.length > 0) {
          tradeId = q.shift();
        } else if (liveEntryTime === m.time && liveEntryDir === dir) {
          tradeId = openTradeId;
        }
      } else {
        const txtUpper = m.text.toUpperCase();
        if (m.kind === 'liquidation' || txtUpper.includes('LIQ')) kind = 'liquidation';
        else if (txtUpper.includes('TSL') || txtUpper.includes('TRAIL')) kind = 'trailingStop';
        else if (txtUpper.includes('TP')) kind = 'takeProfit';
        else if (txtUpper.includes('SL')) kind = 'stopLoss';
        else kind = 'signalExit';
        const dir = m.position === 'aboveBar' ? 'long' : 'short';
        const q = exitQueue.get(`${m.time}:${dir}`);
        if (q && q.length > 0) {
          tradeId = q.shift();
        }
      }
      const labeledText =
        m.text.startsWith('#') || tradeId === undefined ? m.text : `#${tradeId} ${m.text}`;
      return { ...m, text: labeledText, kind };
    });
  }, [chartBacktestResult]);

  // Exact Trailing Stop exit price points to render fine ticks directly inside exit candles
  const trailingStopExits = useMemo(() => {
    const trades = chartBacktestResult?.trades;
    if (!trades || trades.length === 0) return [];
    const out: Array<{ id: number; time: number; price: number; direction: 'long' | 'short' }> = [];
    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      if (t.exitReason === 'استاپ تریل' && Number.isFinite(t.exitPrice) && t.exitPrice > 0) {
        out.push({
          id: t.id,
          time: t.exitTime,
          price: t.exitPrice,
          direction: t.direction,
        });
      }
    }
    return out;
  }, [chartBacktestResult]);

  // Live Full-History Server Backtest when selected top-chart depth exceeds browser render window (e.g. 3,000,000 candles)
  const deepTotalCount = deepHistoryMeta?.totalCount ?? 0;
  const needsDeepServerBacktest =
    backtestMode === 'chart' &&
    !replayActive &&
    !isLoading &&
    deepTotalCount > 0 &&
    deepTotalCount > candles.length;

  useEffect(() => {
    if (!needsDeepServerBacktest) {
      deepBacktestAbortRef.current?.abort();
      deepBacktestAbortRef.current = null;
      setIsDeepBacktestRunning(false);
      setDeepBacktestOutput(null);
      return;
    }

    const timer = window.setTimeout(() => {
      deepBacktestAbortRef.current?.abort();
      const controller = new AbortController();
      deepBacktestAbortRef.current = controller;
      setIsDeepBacktestRunning(true);

      void (async () => {
        try {
          const headers = await buildPremiumFetchHeaders(connectedWallet?.address);
          const response = await fetch('/api/backtest-deep', {
            method: 'POST',
            credentials: 'include',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              marketType: activePair.marketType,
              symbol: activePair.symbol,
              chainId: activePair.chainId,
              pairAddress: activePair.pairAddress,
              interval: timeframe,
              limit: historyLimit,
              script: appliedScript,
              settings,
            }),
          });
          if (!response.ok) {
            return;
          }
          const payload = (await response.json()) as {
            ok?: boolean;
            candleCount?: number;
            oldestTime?: number;
            newestTime?: number;
            durationMs?: number;
            result?: BacktestResult;
          };
          if (controller.signal.aborted) return;
          if (payload.ok && payload.result) {
            setDeepBacktestOutput({
              result: payload.result,
              candleCount: payload.candleCount ?? deepTotalCount,
              oldestTime: payload.oldestTime ?? 0,
              newestTime: payload.newestTime ?? 0,
              durationMs: payload.durationMs ?? 0,
            });
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        } finally {
          if (deepBacktestAbortRef.current === controller) {
            deepBacktestAbortRef.current = null;
            setIsDeepBacktestRunning(false);
          }
        }
      })();
    }, 260);

    return () => {
      window.clearTimeout(timer);
      deepBacktestAbortRef.current?.abort();
    };
  }, [
    needsDeepServerBacktest,
    activePair,
    timeframe,
    historyLimit,
    deepTotalCount,
    appliedScript,
    settings,
    connectedWallet?.address,
  ]);

  // On-demand Server-Side Custom Date-Range Backtest (POST /api/backtest-range with SSE streaming)
  const handleRunRangeBacktest = useCallback(async () => {
    if (!requireFeatureAccess('range_backtest', 'بکتست بازه تاریخ دستی')) return;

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
      const headers = await buildPremiumFetchHeaders(connectedWallet?.address);
      const response = await fetch('/api/backtest-range', {
        method: 'POST',
        credentials: 'include',
        headers,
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
  }, [activePair, rangeConfig, script, settings, connectedWallet?.address, requireFeatureAccess]);

  const handleSelectPair = useCallback((nextPair: MarketPair) => {
    if (
      nextPair.marketType === 'forex' &&
      !requireFeatureAccess('forex_markets', 'بازارهای فارکس، طلا و جفت‌ارزها')
    ) {
      return;
    }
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
    if (nextPair.marketType === 'forex' || nextPair.marketType === 'mexc_futures') {
      setHistoryLimit((prev) => (prev > 300_000 ? 300_000 : prev));
    }
    if (nextPair.marketType === 'dex') {
      const evmTheGraphChains = new Set([
        'ethereum',
        'bsc',
        'base',
        'arbitrum',
        'polygon',
        'optimism',
        'avalanche',
        'berachain',
        'unichain',
        'hyperevm',
      ]);
      const isTheGraphEvm = Boolean(nextPair.chainId && evmTheGraphChains.has(nextPair.chainId));
      setHistoryLimit((prev) => (prev > 10_000 ? 10_000 : prev));
      const minDexMs = isTheGraphEvm ? Date.UTC(2021, 0, 1) : Date.now() - 175 * 86_400_000;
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
  }, [requireFeatureAccess]);

  const handleCancelRangeBacktest = useCallback(() => {
    rangeAbortRef.current?.abort();
    rangeAbortRef.current = null;
    setIsRangeRunning(false);
    setRangeProgress(null);
  }, []);

  const handleRunBacktest = useCallback(() => {
    setLiveStrategyError(null);
    setLiveStrategyPreviewPlots(null);
    if (backtestMode === 'range') {
      void handleRunRangeBacktest();
      return;
    }
    setAppliedScript(script);
    if (activeTab === 'editor') {
      setActiveTab('metrics');
    }
  }, [backtestMode, handleRunRangeBacktest, script, activeTab]);

  const handleRunBacktestFromFloat = useCallback(() => {
    setLiveStrategyError(null);
    setLiveStrategyPreviewPlots(null);
    if (backtestMode === 'range') {
      void handleRunRangeBacktest();
      return;
    }
    setAppliedScript(script);
  }, [backtestMode, handleRunRangeBacktest, script]);

  const triggerJustSavedFlash = useCallback(() => {
    setJustSavedFlash(true);
    if (justSavedTimerRef.current !== null) {
      window.clearTimeout(justSavedTimerRef.current);
    }
    justSavedTimerRef.current = window.setTimeout(() => {
      setJustSavedFlash(false);
      justSavedTimerRef.current = null;
    }, 2400);
  }, []);

  const handleSelectPreset = useCallback((preset: StrategyPreset) => {
    setEditingPineIndicatorId(null);
    setActiveSavedScriptId(null);
    setActiveCatalogScriptId(null);
    setActivePresetId(preset.id);
    setScript(preset.code);
    setAppliedScript(preset.code);
    setSaveError(null);
  }, []);

  const handleSelectSavedScript = useCallback((saved: SavedPineScript) => {
    setEditingPineIndicatorId(null);
    setActiveCatalogScriptId(null);
    setActiveSavedScriptId(saved.id);
    setScript(saved.code);
    setAppliedScript(saved.code);
    setSaveError(null);
  }, []);

  const handleSelectCatalogScript = useCallback((sc: PineCatalogScript) => {
    if (sc.locked || (sc.accessTier === 'vip' && !sc.code.trim())) {
      setUpgradePromptFeature(`اسکریپت VIP: ${sc.name}`);
      return;
    }
    setEditingPineIndicatorId(null);
    setActiveSavedScriptId(null);
    setActiveCatalogScriptId(sc.id);
    setScript(sc.code);
    setAppliedScript(sc.code);
    setSaveError(null);
  }, []);

  const handleNewBlankScript = useCallback(() => {
    setEditingPineIndicatorId(null);
    setActiveSavedScriptId(null);
    setActiveCatalogScriptId(null);
    setScript(BLANK_PINE_TEMPLATE);
    setAppliedScript(BLANK_PINE_TEMPLATE);
    setSaveError(null);
  }, []);

  const handleSaveScript = useCallback(
    async ({ name, saveAsNew = false, description = '' }: { name: string; saveAsNew?: boolean; description?: string }) => {
      setIsSavingScript(true);
      setSaveError(null);
      const cleanName = sanitizeScriptName(name);
      const cleanDesc = sanitizeScriptDescription(description);
      const cleanCode = sanitizeScriptCode(script);
      const now = Date.now();
      const existing = !saveAsNew && activeSavedScriptId
        ? savedScripts.find((s) => s.id === activeSavedScriptId) ?? null
        : null;

      if (!existing && savedScripts.length >= 1 && !requireFeatureAccess('unlimited_scripts', 'ذخیره نامحدود استراتژی‌های پاین‌اسکریپت')) {
        setIsSavingScript(false);
        return;
      }

      try {
        if (authMode === 'server' && serverUser?.id) {
          const { script: saved, scripts: nextList } = await apiSaveServerScript({
            id: existing?.id,
            name: cleanName,
            description: cleanDesc,
            code: cleanCode,
          });
          setSavedScripts(nextList);
          writeLocalScripts(scopeKey, nextList);
          setActiveSavedScriptId(saved.id);
        } else if (authMode === 'firebase' && user?.uid && profileReady) {
          if (existing) {
            await updateCloudPineScript(user.uid, existing.id, cleanName, cleanDesc, cleanCode);
            const updatedList = savedScripts
              .map((s) =>
                s.id === existing.id
                  ? { ...s, name: cleanName, description: cleanDesc, code: cleanCode, updatedAtMs: now }
                  : s
              )
              .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
            setSavedScripts(updatedList);
            writeLocalScripts(user.uid, updatedList);
            setActiveSavedScriptId(existing.id);
          } else {
            const created = await createCloudPineScript(user.uid, cleanName, cleanDesc, cleanCode);
            const nextList = [created, ...savedScripts.filter((s) => s.id !== created.id)];
            setSavedScripts(nextList);
            writeLocalScripts(user.uid, nextList);
            setActiveSavedScriptId(created.id);
          }
        } else {
          // Guest or offline fallback: persist locally under active scopeKey
          if (existing) {
            const updatedList = savedScripts
              .map((s) =>
                s.id === existing.id
                  ? { ...s, name: cleanName, description: cleanDesc, code: cleanCode, updatedAtMs: now }
                  : s
              )
              .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
            setSavedScripts(updatedList);
            writeLocalScripts(scopeKey, updatedList);
            if (scopeKey === 'guest') setGuestScriptsSnapshot(updatedList);
            setActiveSavedScriptId(existing.id);
          } else {
            const created: SavedPineScript = {
              id: generateSafeScriptId(),
              name: cleanName,
              description: cleanDesc,
              code: cleanCode,
              createdAtMs: now,
              updatedAtMs: now,
              source: 'local',
            };
            const nextList = [created, ...savedScripts];
            setSavedScripts(nextList);
            writeLocalScripts(scopeKey, nextList);
            if (scopeKey === 'guest') setGuestScriptsSnapshot(nextList);
            setActiveSavedScriptId(created.id);
          }
        }
        setAppliedScript(cleanCode);
        triggerJustSavedFlash();
      } catch (err) {
        console.error('Save Pine Script error:', err);
        setSaveError(
          err instanceof Error
            ? err.message
            : 'خطا در ذخیره استراتژی. لطفاً اتصال اینترنت یا وضعیت ورود خود را بررسی کنید.'
        );
      } finally {
        setIsSavingScript(false);
      }
    },
    [
      script,
      activeSavedScriptId,
      savedScripts,
      authMode,
      serverUser?.id,
      user?.uid,
      profileReady,
      scopeKey,
      triggerJustSavedFlash,
      requireFeatureAccess,
    ]
  );

  const handleRenameSavedScript = useCallback(
    async (scriptId: string, newName: string) => {
      const target = savedScripts.find((s) => s.id === scriptId);
      if (!target) return;
      const cleanName = sanitizeScriptName(newName);
      setSaveError(null);
      try {
        if (authMode === 'server' && serverUser?.id) {
          const { scripts: nextList } = await apiSaveServerScript({
            id: scriptId,
            name: cleanName,
            description: target.description,
            code: target.code,
          });
          setSavedScripts(nextList);
          writeLocalScripts(scopeKey, nextList);
          triggerJustSavedFlash();
          return;
        }
        if (authMode === 'firebase' && user?.uid && profileReady) {
          await updateCloudPineScript(user.uid, scriptId, cleanName, target.description, target.code);
        }
        const nextList = savedScripts.map((s) =>
          s.id === scriptId ? { ...s, name: cleanName, updatedAtMs: Date.now() } : s
        );
        setSavedScripts(nextList);
        writeLocalScripts(scopeKey, nextList);
        if (scopeKey === 'guest') setGuestScriptsSnapshot(nextList);
        triggerJustSavedFlash();
      } catch (err) {
        console.error('Rename Pine Script error:', err);
        setSaveError('خطا در تغییر نام استراتژی.');
      }
    },
    [savedScripts, authMode, serverUser?.id, user?.uid, profileReady, scopeKey, triggerJustSavedFlash]
  );

  const handleDeleteSavedScript = useCallback(
    async (scriptId: string) => {
      setSaveError(null);
      try {
        if (authMode === 'server' && serverUser?.id) {
          const nextList = await apiDeleteServerScript(scriptId);
          setSavedScripts(nextList);
          writeLocalScripts(scopeKey, nextList);
          if (activeSavedScriptId === scriptId) {
            setActiveSavedScriptId(null);
          }
          return;
        }
        if (authMode === 'firebase' && user?.uid && profileReady) {
          await deleteCloudPineScript(user.uid, scriptId);
        }
        const nextList = savedScripts.filter((s) => s.id !== scriptId);
        setSavedScripts(nextList);
        writeLocalScripts(scopeKey, nextList);
        if (scopeKey === 'guest') setGuestScriptsSnapshot(nextList);
        if (activeSavedScriptId === scriptId) {
          setActiveSavedScriptId(null);
        }
      } catch (err) {
        console.error('Delete Pine Script error:', err);
        setSaveError('خطا در حذف استراتژی.');
      }
    },
    [savedScripts, authMode, serverUser?.id, user?.uid, profileReady, scopeKey, activeSavedScriptId]
  );

  const guestScriptsToImport = useMemo(() => {
    if (scopeKey === 'guest') return [];
    const existingKeys = new Set(savedScripts.map((s) => `${s.name}::${s.code}`));
    return guestScriptsSnapshot.filter((g) => !existingKeys.has(`${g.name}::${g.code}`));
  }, [scopeKey, savedScripts, guestScriptsSnapshot]);

  const handleImportGuestScripts = useCallback(async () => {
    if (scopeKey === 'guest' || guestScriptsToImport.length === 0) return;
    setSaveError(null);
    try {
      if (authMode === 'server' && serverUser?.id) {
        let latestList = savedScripts;
        for (const item of guestScriptsToImport.slice(0, 20)) {
          const { scripts } = await apiSaveServerScript({
            name: item.name,
            description: item.description,
            code: item.code,
          });
          latestList = scripts;
        }
        setSavedScripts(latestList);
        writeLocalScripts(scopeKey, latestList);
        triggerJustSavedFlash();
        return;
      }

      const imported: SavedPineScript[] = [];
      if (authMode === 'firebase' && user?.uid && profileReady) {
        for (const item of guestScriptsToImport.slice(0, 20)) {
          const created = await createCloudPineScript(
            user.uid,
            item.name,
            item.description,
            item.code
          );
          imported.push(created);
        }
      } else {
        const now = Date.now();
        for (const item of guestScriptsToImport.slice(0, 20)) {
          imported.push({
            ...item,
            id: generateSafeScriptId(),
            updatedAtMs: now,
            source: 'local',
          });
        }
      }
      const merged = [...imported, ...savedScripts].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      setSavedScripts(merged);
      writeLocalScripts(scopeKey, merged);
      triggerJustSavedFlash();
    } catch (err) {
      console.error('Import guest scripts error:', err);
      setSaveError('خطا در انتقال استراتژی‌های مهمان به این جیمیل.');
    }
  }, [
    scopeKey,
    authMode,
    serverUser?.id,
    user?.uid,
    profileReady,
    guestScriptsToImport,
    savedScripts,
    triggerJustSavedFlash,
  ]);

  const safeActivePairDrawingKey = useMemo(
    () => (activePair.id || activePair.displayPair).replace(/[^a-zA-Z0-9_:\-]/g, '_').slice(0, 180) || 'default',
    [activePair.id, activePair.displayPair]
  );

  const activeServerDrawings = useMemo(() => {
    if (authMode !== 'server' || !serverDrawingsByPair) return null;
    return serverDrawingsByPair[safeActivePairDrawingKey] ?? [];
  }, [authMode, serverDrawingsByPair, safeActivePairDrawingKey]);

  const handlePersistServerDrawings = useCallback(
    (pairKey: string, nextDrawings: ChartDrawing[]) => {
      if (authMode !== 'server' || !serverUser?.id) return;
      const safeKey = pairKey.replace(/[^a-zA-Z0-9_:\-]/g, '_').slice(0, 180) || 'default';
      setServerDrawingsByPair((prev) => ({ ...(prev ?? {}), [safeKey]: nextDrawings }));
      apiSaveServerDrawings(safeKey, nextDrawings).catch((err) => {
        console.error('Server drawings sync error:', err);
      });
    },
    [authMode, serverUser?.id]
  );

  const activeSavedScript = useMemo(
    () => savedScripts.find((s) => s.id === activeSavedScriptId) ?? null,
    [savedScripts, activeSavedScriptId]
  );

  const saveStatus: 'saved' | 'unsaved' | 'saving' | 'just_saved' = useMemo(() => {
    if (isSavingScript) return 'saving';
    if (justSavedFlash) return 'just_saved';
    if (activeSavedScript && activeSavedScript.code === script) return 'saved';
    const currentPreset = STRATEGY_PRESETS.find((p) => p.id === activePresetId);
    if (!activeSavedScript && currentPreset && currentPreset.code === script) return 'saved';
    return 'unsaved';
  }, [isSavingScript, justSavedFlash, activeSavedScript, script, activePresetId]);

  // Hydrate per-account local profiles on account switch + restore any server-backed profiles
  useEffect(() => {
    let cancelled = false;
    hydratedProfilesScopeRef.current = null;
    const localList = readLocalProfiles(scopeKey, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS);
    setWorkspaceProfiles(localList);
    setActiveProfileId(readLocalActiveProfileId(scopeKey));
    hydratedProfilesScopeRef.current = scopeKey;

    if (scopeKey !== 'guest') {
      void apiGetAccountProfilesBackup(connectedWallet?.address ?? null).then((remoteRaw) => {
        if (cancelled || !Array.isArray(remoteRaw) || remoteRaw.length === 0) return;
        const cleanRemote = sanitizeWorkspaceProfilesList(
          remoteRaw,
          STRATEGY_PRESETS[0].code,
          DEFAULT_SETTINGS
        );
        if (cleanRemote.length === 0) return;
        setWorkspaceProfiles((prev) => {
          const merged = mergeProfilesLists(prev, cleanRemote);
          writeLocalProfiles(scopeKey, merged);
          return merged;
        });
      });
    }

    return () => {
      cancelled = true;
    };
  }, [scopeKey, connectedWallet?.address]);

  // Persist per-account profiles locally immediately + mirror to server backup store when signed in
  useEffect(() => {
    if (hydratedProfilesScopeRef.current !== scopeKey) return;
    writeLocalProfiles(scopeKey, workspaceProfiles);

    if (scopeKey === 'guest') return;
    const timer = window.setTimeout(() => {
      void apiSyncAccountProfilesBackup(workspaceProfiles, connectedWallet?.address ?? null);
      if (authMode === 'server' && serverUser?.id) {
        void apiSaveServerProfiles(workspaceProfiles).catch(() => {
          // best-effort backup mirror
        });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [scopeKey, workspaceProfiles, authMode, serverUser?.id, connectedWallet?.address]);

  useEffect(() => {
    if (hydratedProfilesScopeRef.current !== scopeKey) return;
    writeLocalActiveProfileId(scopeKey, activeProfileId);
  }, [scopeKey, activeProfileId]);

  const currentStrategyDisplayName = useMemo(
    () =>
      activeSavedScript?.name ||
      publishedCatalogScripts.find((s) => s.id === activeCatalogScriptId)?.name ||
      STRATEGY_PRESETS.find((p) => p.id === activePresetId)?.name ||
      extractStrategyNameFromPine(script),
    [activeSavedScript?.name, publishedCatalogScripts, activeCatalogScriptId, activePresetId, script]
  );

  const activeWorkspaceProfile = useMemo(
    () => (activeProfileId ? workspaceProfiles.find((p) => p.id === activeProfileId) ?? null : null),
    [workspaceProfiles, activeProfileId]
  );

  const buildCurrentProfileSnapshot = useCallback(
    () => ({
      strategy: {
        script: sanitizeScriptCode(script),
        activeScriptId: activeSavedScriptId || '',
        strategyName: currentStrategyDisplayName,
        settings: sanitizeSettings(settings, DEFAULT_SETTINGS),
      },
      chart: {
        activePair: sanitizeActivePair(activePair),
        timeframe,
        historyLimit,
        showVolume,
        showIndicators,
        showMarkers,
        showForexSessions,
        selectedTimezone,
        activeIndicators,
      },
    }),
    [
      script,
      activeSavedScriptId,
      currentStrategyDisplayName,
      settings,
      activePair,
      timeframe,
      historyLimit,
      showVolume,
      showIndicators,
      showMarkers,
      showForexSessions,
      selectedTimezone,
      activeIndicators,
    ]
  );

  const handleCreateWorkspaceProfile = useCallback(
    (name: string) => {
      const now = Date.now();
      const snapshot = buildCurrentProfileSnapshot();
      const created: WorkspaceProfile = {
        id: generateProfileId(),
        name: sanitizeProfileName(name),
        createdAtMs: now,
        updatedAtMs: now,
        ...snapshot,
      };
      setWorkspaceProfiles((prev) => [created, ...prev]);
      setActiveProfileId(created.id);
    },
    [buildCurrentProfileSnapshot]
  );

  const handleLoadWorkspaceProfile = useCallback(
    (profile: WorkspaceProfile) => {
      const cleanPair = sanitizeActivePair(profile.chart.activePair);
      const cleanSettings = sanitizeSettings(profile.strategy.settings, DEFAULT_SETTINGS);
      const cleanCode = sanitizeScriptCode(profile.strategy.script);
      const nextHistory =
        !hasPremiumAccess && profile.chart.historyLimit > 5000
          ? 5000
          : profile.chart.historyLimit;

      setActivePair(cleanPair);
      setTimeframe(profile.chart.timeframe);
      setHistoryLimit(nextHistory);
      setShowVolume(profile.chart.showVolume);
      setShowIndicators(profile.chart.showIndicators);
      setShowMarkers(profile.chart.showMarkers);
      setShowForexSessions(profile.chart.showForexSessions);
      setSelectedTimezone(profile.chart.selectedTimezone || 'local');
      setActiveIndicators(profile.chart.activeIndicators);

      setSettings(cleanSettings);
      setScript(cleanCode);
      setAppliedScript(cleanCode);
      setActiveSavedScriptId(profile.strategy.activeScriptId || null);
      setActiveProfileId(profile.id);
    },
    [hasPremiumAccess]
  );

  const handleUpdateWorkspaceProfile = useCallback(
    (profileId: string) => {
      const now = Date.now();
      const snapshot = buildCurrentProfileSnapshot();
      setWorkspaceProfiles((prev) =>
        prev
          .map((p) =>
            p.id === profileId
              ? {
                  ...p,
                  updatedAtMs: now,
                  ...snapshot,
                }
              : p
          )
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      );
      setActiveProfileId(profileId);
    },
    [buildCurrentProfileSnapshot]
  );

  const handleRenameWorkspaceProfile = useCallback((profileId: string, newName: string) => {
    const cleanName = sanitizeProfileName(newName);
    const now = Date.now();
    setWorkspaceProfiles((prev) =>
      prev.map((p) => (p.id === profileId ? { ...p, name: cleanName, updatedAtMs: now } : p))
    );
  }, []);

  const handleDeleteWorkspaceProfile = useCallback((profileId: string) => {
    setWorkspaceProfiles((prev) => prev.filter((p) => p.id !== profileId));
    setActiveProfileId((cur) => (cur === profileId ? null : cur));
  }, []);

  const handleExportProfilesBackup = useCallback(() => {
    const payload = buildProfilesBackupPayload(scopeKey, workspaceProfiles);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ethlab-profiles-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, [scopeKey, workspaceProfiles]);

  const handleImportProfilesBackup = useCallback(
    async (file: File): Promise<{ importedCount: number }> => {
      const text = await file.text();
      const parsed = parseProfilesBackupPayload(text, STRATEGY_PRESETS[0].code, DEFAULT_SETTINGS);
      if (parsed.length === 0) {
        throw new Error('هیچ پروفایل معتبری داخل این فایل یافت نشد.');
      }
      setWorkspaceProfiles((prev) => mergeProfilesLists(prev, parsed));
      return { importedCount: parsed.length };
    },
    []
  );

  const handleNavJump = (tab: PanelTab) => {
    setActiveTab(tab);
    panelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleFocusTrade = useCallback(
    (entryTime: number) => {
      chartTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      const inLoadedWindow =
        candles.length > 0 &&
        entryTime >= candles[0].time &&
        entryTime <= candles[candles.length - 1].time;

      if (!inLoadedWindow && deepHistoryMeta && !deepHistoryMeta.isPaging) {
        const myGen = fetchGenRef.current;
        const marketQs = buildMarketQuery(activePair);
        const winSize = deepHistoryMeta.windowSize;
        setDeepHistoryMeta((prev) => (prev ? { ...prev, isPaging: true } : null));

        void (async () => {
          try {
            const headers = await buildPremiumFetchHeaders(connectedWallet?.address);
            const binRes = await fetch(
              `/api/klines-bin?${marketQs}&interval=${timeframe}&limit=${historyLimit}&window=${winSize}&targetTime=${Math.floor(entryTime)}`,
              {
                method: 'GET',
                credentials: 'include',
                headers,
              }
            );
            if (myGen !== fetchGenRef.current) return;
            if (!binRes.ok) throw new Error(`HTTP ${binRes.status}`);
            const totalCandlesHeader =
              Number(binRes.headers.get('X-Total-Candles')) || deepHistoryMeta.totalCount;
            const windowOffsetHeader = Number(binRes.headers.get('X-Window-Offset')) || 0;
            const buf = await binRes.arrayBuffer();
            if (myGen !== fetchGenRef.current) return;
            const decoded = decodeBinaryCandles(buf);
            setCandles(decoded);
            setDeepHistoryMeta({
              totalCount: totalCandlesHeader,
              windowOffset: windowOffsetHeader,
              windowSize: winSize,
              isPaging: false,
            });
            setTimeout(() => {
              if (myGen === fetchGenRef.current) {
                setFocusTime(entryTime);
                setFocusNonce((n) => n + 1);
              }
            }, 80);
          } catch {
            if (myGen === fetchGenRef.current) {
              setDeepHistoryMeta((prev) => (prev ? { ...prev, isPaging: false } : null));
              setFocusTime(entryTime);
              setFocusNonce((n) => n + 1);
            }
          }
        })();
        return;
      }

      setFocusTime(entryTime);
      setFocusNonce((n) => n + 1);
    },
    [candles, deepHistoryMeta, activePair, timeframe, historyLimit, connectedWallet?.address]
  );

  // Active metrics/trades shown in StrategyPanel & Floating Strategy Modal depend on selected mode
  const useDeepFullBacktest =
    backtestMode === 'chart' && !replayActive && Boolean(deepHistoryMeta) && deepBacktestOutput !== null;

  const activeResult =
    backtestMode === 'range'
      ? rangeOutput?.result ?? null
      : useDeepFullBacktest
        ? deepBacktestOutput.result
        : chartBacktestResult;

  const testedCandleCount =
    backtestMode === 'range'
      ? rangeOutput?.candleCount ?? 0
      : backtestMode === 'chart' && !replayActive && deepHistoryMeta
        ? deepBacktestOutput?.candleCount ?? deepHistoryMeta.totalCount
        : displayedCandles.length;

  const testedTimeframe =
    backtestMode === 'range' ? rangeOutput?.interval ?? rangeConfig.interval : timeframe;

  const dateSpanLabel = useMemo(() => {
    if (backtestMode === 'range') {
      if (rangeOutput && rangeOutput.oldestTime > 0) {
        return `${formatShortDate(rangeOutput.oldestTime)} → ${formatShortDate(rangeOutput.newestTime)}`;
      }
      return `${rangeConfig.startDate} → ${rangeConfig.endDate}`;
    }
    if (useDeepFullBacktest && deepBacktestOutput && deepBacktestOutput.oldestTime > 0) {
      return `${formatShortDate(deepBacktestOutput.oldestTime)} → ${formatShortDate(deepBacktestOutput.newestTime)}`;
    }
    if (displayedCandles.length < 2) return null;
    return `${formatShortDate(displayedCandles[0].time)} → ${formatShortDate(displayedCandles[displayedCandles.length - 1].time)}`;
  }, [backtestMode, rangeOutput, rangeConfig, useDeepFullBacktest, deepBacktestOutput, displayedCandles]);

  const livePrice = latestTick?.close ?? ticker?.lastPrice ?? candles[candles.length - 1]?.close ?? null;
  const priceChangePct = ticker?.priceChangePercent ?? null;

  // Hydrate & persist on-chart trading book per user scope
  useEffect(() => {
    hydratedTradingBookScopeRef.current = null;
    setTradingBook(loadTradingBook(scopeKey));
    hydratedTradingBookScopeRef.current = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    if (hydratedTradingBookScopeRef.current !== scopeKey) return;
    saveTradingBook(scopeKey, tradingBook);
  }, [scopeKey, tradingBook]);

  // Keep LBank & MEXC direct API connection statuses synced for quick-trade execution
  useEffect(() => {
    let cancelled = false;
    const syncDirectExchangeStatuses = () => {
      fetchLBankStatus(alertOwnerKey)
        .then((status) => {
          if (!cancelled) {
            setLbankLiveConnected(Boolean(status?.configured));
          }
        })
        .catch(() => {
          // ignore transient network failures
        });
      fetchMexcStatus(alertOwnerKey)
        .then((status) => {
          if (!cancelled) {
            setMexcLiveConnected(Boolean(status?.configured));
          }
        })
        .catch(() => {
          // ignore transient network failures
        });
    };
    syncDirectExchangeStatuses();
    window.addEventListener('ethlab-direct-api-changed', syncDirectExchangeStatuses);
    return () => {
      cancelled = true;
      window.removeEventListener('ethlab-direct-api-changed', syncDirectExchangeStatuses);
    };
  }, [alertOwnerKey, isPriceAlertModalOpen, isChartStyleModalOpen, isFloatingStrategySettingsOpen]);

  const activeTradeSymbol = useMemo(
    () => (activePair.symbol || activePair.displayPair.replace(/[^A-Za-z0-9]/g, '')).toUpperCase(),
    [activePair.symbol, activePair.displayPair]
  );

  const extraTrackedSymbols = useMemo(() => {
    const syms: string[] = [];
    for (const p of tradingBook.positions) syms.push(p.symbol);
    for (const o of tradingBook.openOrders) syms.push(o.symbol);
    return syms;
  }, [tradingBook.positions, tradingBook.openOrders]);

  const realtimeQuotes = useRealtimeBookPrices({
    activeSymbol: activeTradeSymbol,
    activeMarketType: activePair.marketType,
    fallbackPrice: livePrice,
    extraSymbols: extraTrackedSymbols,
  });

  const activeLiveQuote = realtimeQuotes[activeTradeSymbol] ?? null;

  const activeTradingExchange = chartStyle.tradingExchange;
  const activeTradingMarketMode: TradeMarketMode =
    chartStyle.exchangeMarketModes[activeTradingExchange] ?? 'futures';

  const isActiveExchangeLiveConnected = useMemo(() => {
    if (activeTradingExchange === 'paper') return false;
    if (activeTradingExchange === 'lbank') return lbankLiveConnected;
    if (activeTradingExchange === 'mexc') return mexcLiveConnected;
    const exWh = alertChannels.exchangeWebhook;
    return Boolean(
      exWh &&
        exWh.enabled &&
        exWh.presetId === activeTradingExchange &&
        exWh.webhookUrl.trim()
    );
  }, [activeTradingExchange, lbankLiveConnected, mexcLiveConnected, alertChannels]);

  const showTradeFeedback = useCallback((ok: boolean, text: string) => {
    setTradeFeedback({ ok, text });
    if (tradeFeedbackTimerRef.current !== null) {
      window.clearTimeout(tradeFeedbackTimerRef.current);
    }
    tradeFeedbackTimerRef.current = window.setTimeout(() => {
      setTradeFeedback(null);
      tradeFeedbackTimerRef.current = null;
    }, 5000);
  }, []);

  // Auto-fill pending simulated limit orders in millisecond real-time when live quote crosses limitPrice
  useEffect(() => {
    if (tradingBook.openOrders.length === 0) return;
    const toFill: Array<{ order: LiveOpenOrder; fillPrice: number }> = [];
    for (const ord of tradingBook.openOrders) {
      if (ord.executionMode !== 'paper') continue;
      const q = realtimeQuotes[ord.symbol.toUpperCase()];
      if (!q || q.mid <= 0) continue;
      if (ord.side === 'long' && q.ask <= ord.limitPrice) {
        toFill.push({ order: ord, fillPrice: ord.limitPrice });
      } else if (ord.side === 'short' && q.bid >= ord.limitPrice) {
        toFill.push({ order: ord, fillPrice: ord.limitPrice });
      }
    }
    if (toFill.length === 0) return;

    const filledIds = new Set(toFill.map((x) => x.order.id));
    setTradingBook((prev) => {
      const remainingOrders = prev.openOrders.filter((o) => !filledIds.has(o.id));
      const newPositions: LivePosition[] = toFill.map(({ order, fillPrice }) => {
        const lev = order.marketMode === 'futures' ? Math.max(1, order.leverage) : 1;
        const marginUsd = order.marginUsd;
        const notionalUsd = marginUsd * lev;
        const quantity = fillPrice > 0 ? notionalUsd / fillPrice : 0;
        return {
          id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          pairId: order.pairId,
          pairLabel: order.pairLabel,
          symbol: order.symbol,
          exchange: order.exchange,
          executionMode: order.executionMode,
          marketMode: order.marketMode,
          side: order.side,
          leverage: lev,
          marginMode: order.marginMode,
          entryPrice: fillPrice,
          quantity,
          notionalUsd,
          marginUsd,
          liquidationPrice: computeLiquidationPrice(fillPrice, order.side, lev, order.marketMode),
          openedAt: Date.now(),
        };
      });
      return {
        ...prev,
        openOrders: remainingOrders,
        positions: [...newPositions, ...prev.positions].slice(0, 60),
      };
    });
    showTradeFeedback(true, `سفارش لیمیت ${toFill[0].order.pairLabel} با موفقیت پر شد و به پوزیشن باز تبدیل شد`);
  }, [realtimeQuotes, tradingBook.openOrders, showTradeFeedback]);

  const reconcileMexcLiveSnapshot = useCallback(
    async (fresh = false, signal?: AbortSignal) => {
      if (!mexcLiveConnected || !alertOwnerKey) return;
      const snap = await fetchMexcLivePositions(alertOwnerKey, { fresh, signal });
      if (!snap || !snap.ok || !snap.configured) return;

      setMexcLiveSyncedAt(snap.syncedAt || Date.now());
      setTradingBook((prev) => {
        const keepNonMexcFutPositions = prev.positions.filter(
          (p) => !(p.executionMode === 'mexc_live' && p.exchange === 'mexc' && p.marketMode === 'futures')
        );
        const livePositions: LivePosition[] = snap.positions.map((p) => ({
          id: p.id,
          pairId: p.pairId,
          pairLabel: p.pairLabel,
          symbol: p.symbol,
          exchange: 'mexc',
          executionMode: 'mexc_live',
          marketMode: 'futures',
          side: p.side,
          leverage: p.leverage,
          marginMode: p.marginMode,
          entryPrice: p.entryPrice,
          quantity: p.quantity,
          notionalUsd: p.notionalUsd,
          marginUsd: p.marginUsd,
          liquidationPrice:
            p.liquidationPrice ??
            computeLiquidationPrice(p.entryPrice, p.side, p.leverage, 'futures'),
          openedAt: p.openedAt,
        }));

        const nextPositions = [...livePositions, ...keepNonMexcFutPositions].slice(0, 60);

        let nextOrders = prev.openOrders;
        if (snap.ordersSynced) {
          const keepNonMexcFutOrders = prev.openOrders.filter(
            (o) => !(o.executionMode === 'mexc_live' && o.exchange === 'mexc' && o.marketMode === 'futures')
          );
          const liveOrders: LiveOpenOrder[] = snap.openOrders.map((o) => ({
            id: o.id,
            pairId: o.pairId,
            pairLabel: o.pairLabel,
            symbol: o.symbol,
            exchange: 'mexc',
            executionMode: 'mexc_live',
            marketMode: 'futures',
            side: o.side,
            leverage: o.leverage,
            marginMode: o.marginMode,
            orderType: 'limit',
            limitPrice: o.limitPrice,
            quantity: o.quantity,
            notionalUsd: o.notionalUsd,
            marginUsd: o.marginUsd,
            createdAt: o.createdAt,
            exchangeOrderId: o.exchangeOrderId,
          }));
          nextOrders = [...liveOrders, ...keepNonMexcFutOrders].slice(0, 60);
        }

        // Shallow equality guard so 500ms polling causes zero unnecessary React re-renders when nothing changed
        const samePos =
          nextPositions.length === prev.positions.length &&
          nextPositions.every((np, idx) => {
            const op = prev.positions[idx];
            return (
              op &&
              op.id === np.id &&
              op.side === np.side &&
              op.quantity === np.quantity &&
              op.entryPrice === np.entryPrice &&
              op.marginUsd === np.marginUsd &&
              op.leverage === np.leverage &&
              op.liquidationPrice === np.liquidationPrice
            );
          });

        const sameOrd =
          nextOrders.length === prev.openOrders.length &&
          nextOrders.every((no, idx) => {
            const oo = prev.openOrders[idx];
            return (
              oo &&
              oo.id === no.id &&
              oo.limitPrice === no.limitPrice &&
              oo.quantity === no.quantity
            );
          });

        if (samePos && sameOrd) return prev;
        return {
          ...prev,
          positions: nextPositions,
          openOrders: nextOrders,
        };
      });
    },
    [mexcLiveConnected, alertOwnerKey]
  );

  // Real-time 500ms MEXC Futures position & open order monitor (auto-pauses when tab is hidden)
  useEffect(() => {
    if (!mexcLiveConnected || !alertOwnerKey) {
      setMexcLiveSyncedAt(null);
      return;
    }
    let cancelled = false;
    let timer: number | null = null;
    let controller: AbortController | null = null;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void tick();
      }, delayMs);
    };

    const tick = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        scheduleNext(1500);
        return;
      }
      controller?.abort();
      controller = new AbortController();
      try {
        await reconcileMexcLiveSnapshot(false, controller.signal);
      } finally {
        if (!cancelled) {
          scheduleNext(500);
        }
      }
    };

    const onVisibility = () => {
      if (!cancelled && document.visibilityState === 'visible') {
        scheduleNext(50);
      }
    };

    void tick();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mexcLiveConnected, alertOwnerKey, reconcileMexcLiveSnapshot]);

  const activeTradeSymbolNorm = useMemo(
    () => activeTradeSymbol.replace(/[^A-Z0-9]/gi, '').toUpperCase(),
    [activeTradeSymbol]
  );

  const activeSymbolPositions = useMemo(
    () =>
      tradingBook.positions.filter(
        (p) => p.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() === activeTradeSymbolNorm
      ),
    [tradingBook.positions, activeTradeSymbolNorm]
  );

  const activeSymbolOpenOrders = useMemo(
    () =>
      tradingBook.openOrders.filter(
        (o) => o.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() === activeTradeSymbolNorm
      ),
    [tradingBook.openOrders, activeTradeSymbolNorm]
  );

  const handleQuickChangeMarketMode = useCallback((mode: TradeMarketMode) => {
    setChartStyle((prev) => ({
      ...prev,
      exchangeMarketModes: {
        ...prev.exchangeMarketModes,
        [prev.tradingExchange]: mode,
      },
    }));
  }, []);

  const handleQuickExecuteOrder = useCallback(
    async (params: { action: 'buy' | 'sell'; orderType: TradeOrderType; limitPrice?: number }) => {
      if (tradeSubmitting) return;
      const sizeUsdt = Number(String(chartStyle.tradingOrderSize || '').trim());
      if (!Number.isFinite(sizeUsdt) || sizeUsdt <= 0) {
        showTradeFeedback(false, 'حجم سفارش (USDT) باید بزرگ‌تر از صفر باشد.');
        return;
      }

      const marketPrice =
        params.action === 'buy'
          ? activeLiveQuote?.ask ?? livePrice ?? 0
          : activeLiveQuote?.bid ?? livePrice ?? 0;

      const targetPrice =
        params.orderType === 'limit' ? Number(params.limitPrice ?? marketPrice) : marketPrice;

      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        showTradeFeedback(false, 'قیمت لحظه‌ای نماد هنوز آماده نیست.');
        return;
      }

      const exchange = activeTradingExchange;
      const marketMode = activeTradingMarketMode;
      const leverage = marketMode === 'futures' ? Math.max(1, Math.min(125, chartStyle.tradingLeverage)) : 1;
      const marginMode: TradeMarginMode = chartStyle.tradingMarginMode;
      const posSide: 'long' | 'short' = params.action === 'buy' ? 'long' : 'short';

      setTradeSubmitting(params.action);
      try {
        let executionMode: 'lbank_live' | 'mexc_live' | 'webhook_live' | 'paper' = 'paper';
        let exchangeOrderId: string | undefined;
        let feedbackText = '';

        // 1. Direct LBank / MEXC API real execution when configured
        if (exchange === 'lbank' && lbankLiveConnected) {
          const res = await executeLBankManualTrade({
            ownerKey: alertOwnerKey,
            pairLabel: activePair.displayPair,
            symbol: activeTradeSymbol,
            action: params.action,
            orderType: params.orderType,
            marketMode,
            price: targetPrice,
            orderSize: String(sizeUsdt),
            orderSizeUnit: 'usdt',
            leverage,
            marginMode,
          });
          if (!res.ok) {
            showTradeFeedback(false, res.error || 'ثبت سفارش در LBank ناموفق بود.');
            return;
          }
          executionMode = 'lbank_live';
          exchangeOrderId = res.orderId;
          feedbackText = res.summaryFa || 'سفارش واقعی روی LBank ثبت شد.';
        } else if (exchange === 'mexc' && mexcLiveConnected) {
          const res = await executeMexcManualTrade({
            ownerKey: alertOwnerKey,
            pairLabel: activePair.displayPair,
            symbol: activeTradeSymbol,
            action: params.action,
            orderType: params.orderType,
            marketMode,
            price: targetPrice,
            orderSize: String(sizeUsdt),
            orderSizeUnit: 'usdt',
            leverage,
            marginMode,
          });
          if (!res.ok) {
            showTradeFeedback(false, res.error || 'ثبت سفارش در MEXC ناموفق بود.');
            return;
          }
          executionMode = 'mexc_live';
          exchangeOrderId = res.orderId;
          feedbackText = res.summaryFa || 'سفارش واقعی روی MEXC ثبت شد.';
        } else if (
          exchange !== 'paper' &&
          alertChannels.exchangeWebhook.enabled &&
          alertChannels.exchangeWebhook.presetId === exchange &&
          alertChannels.exchangeWebhook.webhookUrl.trim()
        ) {
          // 2. Configured Exchange Webhook real dispatch
          const dispatchRes = await dispatchRemoteAlertChannels({
            ownerKey: alertOwnerKey,
            isTest: false,
            kind: 'price',
            pairId: activePair.id,
            pairLabel: activePair.displayPair,
            marketType: activePair.marketType,
            symbol: activeTradeSymbol,
            timeframe,
            condition: params.action === 'buy' ? 'crossing_up' : 'crossing_down',
            targetPrice,
            triggeredPrice: targetPrice,
            signalAction: params.action,
            message: `معامله مستقیم از چارت (${marketMode === 'futures' ? `فیوچرز ${leverage}x` : 'اسپات'})`,
            channels: {
              ...alertChannels,
              exchangeWebhook: {
                ...alertChannels.exchangeWebhook,
                orderSize: String(sizeUsdt),
                buyOrderType: params.orderType,
                sellOrderType: params.orderType,
              },
            },
            sendTelegram: false,
            sendWebhook: false,
            sendExchange: true,
          });
          if (dispatchRes.error || (dispatchRes.exchange && !dispatchRes.exchange.ok)) {
            showTradeFeedback(
              false,
              dispatchRes.exchange?.error || dispatchRes.error || 'ارسال سفارش به صرافی ناموفق بود.'
            );
            return;
          }
          executionMode = 'webhook_live';
          feedbackText =
            dispatchRes.exchange?.summaryFa ||
            `سفارش ${params.action === 'buy' ? 'خرید' : 'فروش'} به ${getTradingExchangeShortName(exchange)} ارسال شد.`;
        } else {
          // 3. Instant local simulation (Paper / preview mode when no live API key is connected)
          executionMode = 'paper';
          const sideFa =
            marketMode === 'futures'
              ? params.action === 'buy'
                ? `لانگ ${leverage}x`
                : `شورت ${leverage}x`
              : params.action === 'buy'
                ? 'خرید اسپات'
                : 'فروش اسپات';
          feedbackText = `${params.orderType === 'limit' ? 'سفارش لیمیت' : 'پوزیشن'} ${sideFa} ${activePair.displayPair} روی ${getTradingExchangeShortName(exchange)} ثبت شد (شبیه‌ساز).`;
        }

        const notionalUsd = sizeUsdt * leverage;
        const quantity = notionalUsd / targetPrice;

        if (params.orderType === 'limit') {
          const newOrder: LiveOpenOrder = {
            id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            pairId: activePair.id,
            pairLabel: activePair.displayPair,
            symbol: activeTradeSymbol,
            exchange,
            executionMode,
            marketMode,
            side: posSide,
            leverage,
            marginMode,
            orderType: 'limit',
            limitPrice: targetPrice,
            quantity,
            notionalUsd,
            marginUsd: sizeUsdt,
            createdAt: Date.now(),
            exchangeOrderId,
          };
          setTradingBook((prev) => ({
            ...prev,
            openOrders: [newOrder, ...prev.openOrders].slice(0, 60),
          }));
        } else {
          const newPos: LivePosition = {
            id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            pairId: activePair.id,
            pairLabel: activePair.displayPair,
            symbol: activeTradeSymbol,
            exchange,
            executionMode,
            marketMode,
            side: posSide,
            leverage,
            marginMode,
            entryPrice: targetPrice,
            quantity,
            notionalUsd,
            marginUsd: sizeUsdt,
            liquidationPrice: computeLiquidationPrice(targetPrice, posSide, leverage, marketMode),
            openedAt: Date.now(),
            exchangeOrderId,
          };
          setTradingBook((prev) => ({
            ...prev,
            positions: [newPos, ...prev.positions].slice(0, 60),
          }));
        }

        showTradeFeedback(true, feedbackText);
        if (executionMode === 'mexc_live') {
          void reconcileMexcLiveSnapshot(true);
        }
      } finally {
        setTradeSubmitting(null);
      }
    },
    [
      tradeSubmitting,
      chartStyle.tradingOrderSize,
      chartStyle.tradingLeverage,
      chartStyle.tradingMarginMode,
      activeLiveQuote,
      livePrice,
      activeTradingExchange,
      activeTradingMarketMode,
      lbankLiveConnected,
      mexcLiveConnected,
      alertOwnerKey,
      activePair.id,
      activePair.displayPair,
      activePair.marketType,
      activeTradeSymbol,
      alertChannels,
      timeframe,
      showTradeFeedback,
      reconcileMexcLiveSnapshot,
    ]
  );

  const handleClosePosition = useCallback(
    async (pos: LivePosition, markPrice: number) => {
      if (closingPositionId) return;
      const exitPrice = Number.isFinite(markPrice) && markPrice > 0 ? markPrice : pos.entryPrice;
      setClosingPositionId(pos.id);
      try {
        if (
          (pos.executionMode === 'lbank_live' && pos.exchange === 'lbank' && lbankLiveConnected) ||
          (pos.executionMode === 'mexc_live' && pos.exchange === 'mexc' && mexcLiveConnected)
        ) {
          const closeAction: 'buy' | 'sell' = pos.side === 'long' ? 'sell' : 'buy';
          const execFn = pos.exchange === 'mexc' ? executeMexcManualTrade : executeLBankManualTrade;
          const exLabel = pos.exchange === 'mexc' ? 'MEXC' : 'LBank';
          const res = await execFn({
            ownerKey: alertOwnerKey,
            pairLabel: pos.pairLabel,
            symbol: pos.symbol,
            action: closeAction,
            orderType: 'market',
            marketMode: pos.marketMode,
            price: exitPrice,
            orderSize: String(pos.marginUsd),
            orderSizeUnit: 'usdt',
            leverage: pos.leverage,
            marginMode: pos.marginMode,
            isExit: true,
            closedDirection: pos.side,
          });
          if (!res.ok) {
            showTradeFeedback(false, res.error || `بستن پوزیشن در ${exLabel} ناموفق بود.`);
            return;
          }
        }

        const { pnlUsd, roiPct } = computePositionPnl(pos, exitPrice);
        const closed: ClosedTradeRecord = {
          id: `cls_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          pairLabel: pos.pairLabel,
          symbol: pos.symbol,
          exchange: pos.exchange,
          executionMode: pos.executionMode,
          marketMode: pos.marketMode,
          side: pos.side,
          leverage: pos.leverage,
          entryPrice: pos.entryPrice,
          exitPrice,
          quantity: pos.quantity,
          realizedPnlUsd: pnlUsd,
          realizedRoiPct: roiPct,
          openedAt: pos.openedAt,
          closedAt: Date.now(),
          closeReason: 'manual',
        };

        setTradingBook((prev) => ({
          ...prev,
          positions: prev.positions.filter((p) => p.id !== pos.id),
          history: [closed, ...prev.history].slice(0, 120),
        }));

        const sign = pnlUsd >= 0 ? '+' : '-';
        showTradeFeedback(
          true,
          `پوزیشن ${pos.pairLabel} بسته شد · سود/زیان: ${sign}$${Math.abs(pnlUsd).toFixed(2)}`
        );
        if (pos.executionMode === 'mexc_live') {
          void reconcileMexcLiveSnapshot(true);
        }
      } finally {
        setClosingPositionId(null);
      }
    },
    [
      closingPositionId,
      lbankLiveConnected,
      mexcLiveConnected,
      alertOwnerKey,
      showTradeFeedback,
      reconcileMexcLiveSnapshot,
    ]
  );

  const handleRemovePosition = useCallback(
    (pos: LivePosition) => {
      setTradingBook((prev) => ({
        ...prev,
        positions: prev.positions.filter((p) => p.id !== pos.id),
      }));
      showTradeFeedback(true, `ردیف ${pos.pairLabel} از لیست نمایش حذف شد.`);
    },
    [showTradeFeedback]
  );

  const handleReversePosition = useCallback(
    async (pos: LivePosition, markPrice: number) => {
      if (closingPositionId || pos.marketMode !== 'futures') return;
      const execPrice = Number.isFinite(markPrice) && markPrice > 0 ? markPrice : pos.entryPrice;
      const nextSide: 'long' | 'short' = pos.side === 'long' ? 'short' : 'long';
      setClosingPositionId(pos.id);
      try {
        if (
          (pos.executionMode === 'lbank_live' && pos.exchange === 'lbank' && lbankLiveConnected) ||
          (pos.executionMode === 'mexc_live' && pos.exchange === 'mexc' && mexcLiveConnected)
        ) {
          const execFn = pos.exchange === 'mexc' ? executeMexcManualTrade : executeLBankManualTrade;
          const closeRes = await execFn({
            ownerKey: alertOwnerKey,
            pairLabel: pos.pairLabel,
            symbol: pos.symbol,
            action: pos.side === 'long' ? 'sell' : 'buy',
            orderType: 'market',
            marketMode: 'futures',
            price: execPrice,
            orderSize: String(pos.marginUsd),
            orderSizeUnit: 'usdt',
            leverage: pos.leverage,
            marginMode: pos.marginMode,
            isExit: true,
            closedDirection: pos.side,
          });
          if (!closeRes.ok) {
            showTradeFeedback(false, closeRes.error || 'بستن پوزیشن برای معکوس کردن ناموفق بود.');
            return;
          }
          const openRes = await execFn({
            ownerKey: alertOwnerKey,
            pairLabel: pos.pairLabel,
            symbol: pos.symbol,
            action: nextSide === 'long' ? 'buy' : 'sell',
            orderType: 'market',
            marketMode: 'futures',
            price: execPrice,
            orderSize: String(pos.marginUsd),
            orderSizeUnit: 'usdt',
            leverage: pos.leverage,
            marginMode: pos.marginMode,
          });
          if (!openRes.ok) {
            showTradeFeedback(false, openRes.error || 'باز کردن پوزیشن معکوس ناموفق بود.');
            return;
          }
        }

        const { pnlUsd, roiPct } = computePositionPnl(pos, execPrice);
        const closed: ClosedTradeRecord = {
          id: `cls_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          pairLabel: pos.pairLabel,
          symbol: pos.symbol,
          exchange: pos.exchange,
          executionMode: pos.executionMode,
          marketMode: pos.marketMode,
          side: pos.side,
          leverage: pos.leverage,
          entryPrice: pos.entryPrice,
          exitPrice: execPrice,
          quantity: pos.quantity,
          realizedPnlUsd: pnlUsd,
          realizedRoiPct: roiPct,
          openedAt: pos.openedAt,
          closedAt: Date.now(),
          closeReason: 'reverse',
        };
        const reversed: LivePosition = {
          ...pos,
          id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          side: nextSide,
          entryPrice: execPrice,
          quantity: pos.notionalUsd / execPrice,
          liquidationPrice: computeLiquidationPrice(execPrice, nextSide, pos.leverage, 'futures'),
          openedAt: Date.now(),
        };

        setTradingBook((prev) => ({
          ...prev,
          positions: [reversed, ...prev.positions.filter((p) => p.id !== pos.id)],
          history: [closed, ...prev.history].slice(0, 120),
        }));
        showTradeFeedback(
          true,
          `پوزیشن ${pos.pairLabel} به ${nextSide === 'long' ? 'لانگ' : 'شورت'} ${pos.leverage}x معکوس شد.`
        );
        if (pos.executionMode === 'mexc_live') {
          void reconcileMexcLiveSnapshot(true);
        }
      } finally {
        setClosingPositionId(null);
      }
    },
    [
      closingPositionId,
      lbankLiveConnected,
      mexcLiveConnected,
      alertOwnerKey,
      showTradeFeedback,
      reconcileMexcLiveSnapshot,
    ]
  );

  const handleCloseAllPositions = useCallback(async () => {
    if (tradingBook.positions.length === 0) return;
    const snapshot = [...tradingBook.positions];
    for (const pos of snapshot) {
      const sym = pos.symbol.toUpperCase();
      const norm = sym.replace(/[^A-Z0-9]/gi, '');
      const q = realtimeQuotes[sym] ?? realtimeQuotes[norm];
      const mark =
        norm === activeTradeSymbolNorm && livePrice
          ? livePrice
          : q?.mid ?? pos.entryPrice;
      await handleClosePosition(pos, mark);
    }
  }, [tradingBook.positions, realtimeQuotes, activeTradeSymbolNorm, livePrice, handleClosePosition]);

  const handleCancelOrder = useCallback(
    async (order: LiveOpenOrder) => {
      if (cancelingOrderId) return;
      setCancelingOrderId(order.id);
      try {
        if (
          order.exchangeOrderId &&
          ((order.executionMode === 'lbank_live' && order.exchange === 'lbank' && lbankLiveConnected) ||
            (order.executionMode === 'mexc_live' && order.exchange === 'mexc' && mexcLiveConnected))
        ) {
          const cancelFn = order.exchange === 'mexc' ? cancelMexcManualOrder : cancelLBankManualOrder;
          const exLabel = order.exchange === 'mexc' ? 'MEXC' : 'LBank';
          const res = await cancelFn({
            ownerKey: alertOwnerKey,
            pairLabel: order.pairLabel,
            symbol: order.symbol,
            marketMode: order.marketMode,
            orderId: order.exchangeOrderId,
          });
          if (!res.ok) {
            showTradeFeedback(false, res.error || `لغو سفارش در ${exLabel} ناموفق بود.`);
            return;
          }
        }
        setTradingBook((prev) => ({
          ...prev,
          openOrders: prev.openOrders.filter((o) => o.id !== order.id),
        }));
        showTradeFeedback(true, `سفارش لیمیت ${order.pairLabel} لغو شد.`);
        if (order.executionMode === 'mexc_live') {
          void reconcileMexcLiveSnapshot(true);
        }
      } finally {
        setCancelingOrderId(null);
      }
    },
    [
      cancelingOrderId,
      lbankLiveConnected,
      mexcLiveConnected,
      alertOwnerKey,
      showTradeFeedback,
      reconcileMexcLiveSnapshot,
    ]
  );

  const handleClearTradeHistory = useCallback(() => {
    setTradingBook((prev) => ({ ...prev, history: [] }));
  }, []);

  const quickTradeOverlayElement = useMemo(() => {
    if (!chartStyle.showChartTradeBar) return null;
    return (
      <ChartQuickTradeBar
        isDark={isDark}
        pairLabel={activePair.displayPair}
        quote={activeLiveQuote}
        fallbackPrice={livePrice}
        exchange={activeTradingExchange}
        marketMode={activeTradingMarketMode}
        leverage={chartStyle.tradingLeverage}
        marginMode={chartStyle.tradingMarginMode}
        orderSize={chartStyle.tradingOrderSize}
        orderType={chartStyle.tradingOrderType}
        isLiveConnected={isActiveExchangeLiveConnected}
        isSubmitting={tradeSubmitting}
        lastFeedback={tradeFeedback}
        onChangeMarketMode={handleQuickChangeMarketMode}
        onChangeLeverage={(lev) => setChartStyle((prev) => ({ ...prev, tradingLeverage: lev }))}
        onChangeMarginMode={(mode) => setChartStyle((prev) => ({ ...prev, tradingMarginMode: mode }))}
        onChangeOrderSize={(size) => setChartStyle((prev) => ({ ...prev, tradingOrderSize: size }))}
        onChangeOrderType={(type) => setChartStyle((prev) => ({ ...prev, tradingOrderType: type }))}
        onExecuteOrder={handleQuickExecuteOrder}
        onOpenSettings={() => {
          setChartStyleInitialTab('trading');
          setIsChartStyleModalOpen(true);
        }}
      />
    );
  }, [
    chartStyle.showChartTradeBar,
    chartStyle.tradingLeverage,
    chartStyle.tradingMarginMode,
    chartStyle.tradingOrderSize,
    chartStyle.tradingOrderType,
    isDark,
    activePair.displayPair,
    activeLiveQuote,
    livePrice,
    activeTradingExchange,
    activeTradingMarketMode,
    isActiveExchangeLiveConnected,
    tradeSubmitting,
    tradeFeedback,
    handleQuickChangeMarketMode,
    handleQuickExecuteOrder,
  ]);

  const activePairAlerts = useMemo(
    () => priceAlerts.filter((a) => a.pairId === activePair.id),
    [priceAlerts, activePair.id]
  );

  const activePairActiveAlertCount = useMemo(
    () => activePairAlerts.filter((a) => a.active).length,
    [activePairAlerts]
  );

  const handleOpenQuickAlert = useCallback(
    (price: number) => {
      if (!requireFeatureAccess('price_alerts', 'هشدار قیمت و تلگرام')) return;
      setAlertDraftPrice(price);
      setAlertModalKind('price');
      setAlertModalTab('create');
      setAlertDraftNonce((n) => n + 1);
      setIsPriceAlertModalOpen(true);
    },
    [requireFeatureAccess]
  );

  const handleAddPriceAlert = useCallback(
    async (input: CreateAlertInput): Promise<{ ok: boolean; error?: string }> => {
      const nextAlert: PriceAlert = {
        id: `pa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kind: input.kind,
        pairId: activePair.id,
        pairLabel: activePair.displayPair,
        marketType: activePair.marketType,
        symbol: activePair.symbol,
        chainId: activePair.chainId,
        pairAddress: activePair.pairAddress,
        timeframe: input.timeframe,
        targetPrice: input.targetPrice,
        condition: input.condition,
        oscillatorId: input.oscillatorId,
        oscillatorParams: input.oscillatorParams,
        oscillatorCondition: input.oscillatorCondition,
        oscillatorThreshold: input.oscillatorThreshold,
        pineSignal: input.pineSignal,
        pineScript: input.pineScript,
        pineName: input.pineName,
        pineAllowShort: input.pineAllowShort,
        pineBacktestSettings: input.pineBacktestSettings,
        volumeMaType: input.volumeMaType,
        volumeMaLength: input.volumeMaLength,
        volumeCondition: input.volumeCondition,
        volumeThreshold: input.volumeThreshold,
        volumeMaMultiplier: input.volumeMaMultiplier,
        confirmOnClose: input.confirmOnClose,
        frequency: input.frequency,
        message: input.message,
        active: true,
        serverEnabled: input.serverEnabled,
        serverSynced: false,
        channels: input.channels,
        createdAt: Date.now(),
        triggerCount: 0,
      };

      if (input.serverEnabled) {
        const srvRes = await syncCreateServerAlert({
          ownerKey: alertOwnerKey,
          alert: nextAlert,
          channels: alertChannelsRef.current,
          currentPrice: livePrice,
        });
        if (!srvRes.ok) {
          return { ok: false, error: srvRes.error || 'ثبت هشدار روی موتور سرور ناموفق بود.' };
        }
        nextAlert.serverSynced = true;
      }

      setPriceAlerts((prev) => [nextAlert, ...prev]);
      return { ok: true };
    },
    [activePair, alertOwnerKey, livePrice]
  );

  const handleTogglePriceAlert = useCallback(
    (alertId: string) => {
      const target = priceAlertsRef.current.find((a) => a.id === alertId);
      const nextActive = target ? !target.active : false;
      setPriceAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, active: !a.active } : a))
      );
      if (target?.serverEnabled) {
        void syncUpdateServerAlert({ ownerKey: alertOwnerKey, alertId, active: nextActive });
      }
    },
    [alertOwnerKey]
  );

  const handleToggleAlertExchange = useCallback(
    async (alertId: string, nextEnabled: boolean): Promise<{ ok: boolean; error?: string }> => {
      const target = priceAlertsRef.current.find((a) => a.id === alertId);
      if (!target) return { ok: false, error: 'هشدار یافت نشد.' };

      if (target.serverEnabled) {
        const res = await syncUpdateServerAlert({
          ownerKey: alertOwnerKey,
          alertId,
          exchangeEnabled: nextEnabled,
          channels: alertChannelsRef.current,
        });
        if (!res.ok) {
          return { ok: false, error: res.error || 'تغییر وضعیت اتصال به صرافی روی سرور ناموفق بود.' };
        }
        setPriceAlerts((prev) =>
          prev.map((a) =>
            a.id === alertId
              ? {
                  ...a,
                  channels: { ...a.channels, exchange: Boolean(res.hasExchange ?? nextEnabled) },
                  exchangePresetId: res.exchangePresetId ?? alertChannelsRef.current.exchangeWebhook.presetId,
                }
              : a
          )
        );
        return { ok: true };
      }

      setPriceAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? {
                ...a,
                channels: { ...a.channels, exchange: nextEnabled },
                exchangePresetId: alertChannelsRef.current.exchangeWebhook.presetId,
              }
            : a
        )
      );
      return { ok: true };
    },
    [alertOwnerKey]
  );

  const handleRearmPriceAlert = useCallback(
    (alertId: string) => {
      const target = priceAlertsRef.current.find((a) => a.id === alertId);
      setPriceAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, active: true, lastTriggeredAt: undefined } : a))
      );
      if (target?.serverEnabled) {
        void syncUpdateServerAlert({ ownerKey: alertOwnerKey, alertId, active: true, rearm: true });
      }
    },
    [alertOwnerKey]
  );

  const handleDeletePriceAlert = useCallback(
    (alertId: string) => {
      const target = priceAlertsRef.current.find((a) => a.id === alertId);
      setPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
      if (target?.serverEnabled) {
        void syncDeleteServerAlert({ ownerKey: alertOwnerKey, alertId });
      }
    },
    [alertOwnerKey]
  );

  const handleTestBrowserAlert = useCallback(() => {
    playAlertChime();
    const samplePrice = livePrice ?? 2500;
    const msg = `تست هشدار ${activePair.displayPair} روی $${formatAssetPrice(samplePrice)}`;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void requestBrowserNotificationPermission().then((perm) => {
        if (perm === 'granted') {
          triggerBrowserNotification(`${siteBrandName} — ${activePair.displayPair}`, msg);
        }
      });
    } else {
      triggerBrowserNotification(`${siteBrandName} — ${activePair.displayPair}`, msg);
    }
    const toastId = `toast_test_${Date.now()}`;
    setTriggeredAlertToasts((prev) => [
      {
        id: toastId,
        alertId: 'test',
        kind: 'price',
        pairLabel: activePair.displayPair,
        targetPrice: samplePrice,
        triggeredPrice: samplePrice,
        condition: 'crossing',
        message: msg,
        triggeredAt: Date.now(),
        deliverySummary: 'تست صدا و اعلان مرورگر انجام شد',
      },
      ...prev.slice(0, 3),
    ]);
  }, [activePair.displayPair, livePrice]);

  // Real-time Price Crossing Watcher for active pair (instant browser audio/popup; 24/7 server handles remote delivery when serverEnabled)
  useEffect(() => {
    const tickPrice = latestTick?.close ?? ticker?.lastPrice ?? null;
    if (tickPrice === null || !Number.isFinite(tickPrice) || tickPrice <= 0) return;

    const prev = prevAlertPriceRef.current;
    if (!prev || prev.pairId !== activePair.id) {
      prevAlertPriceRef.current = { pairId: activePair.id, price: tickPrice };
      return;
    }

    const prevPrice = prev.price;
    prevAlertPriceRef.current = { pairId: activePair.id, price: tickPrice };
    if (prevPrice === tickPrice) return;

    const candidates = priceAlertsRef.current.filter(
      (a) => a.pairId === activePair.id && a.active && (a.kind === 'price' || !a.kind)
    );
    if (candidates.length === 0) return;

    const matched = candidates.filter((alert) =>
      checkAlertCrossed(alert, prevPrice, tickPrice, latestTick?.high, latestTick?.low)
    );
    if (matched.length === 0) return;

    const now = Date.now();
    const matchedIds = new Set(matched.map((m) => m.id));
    setPriceAlerts((current) =>
      current.map((a) => {
        if (!matchedIds.has(a.id)) return a;
        return {
          ...a,
          lastTriggeredAt: now,
          triggerCount: a.triggerCount + 1,
          active: a.frequency === 'once' ? false : true,
        };
      })
    );

    const channelsSnapshot = alertChannelsRef.current;
    let chimePlayed = false;

    for (const alert of matched) {
      localTriggeredAtByAlertRef.current.set(alert.id, now);

      if (alert.channels.sound && !chimePlayed) {
        playAlertChime();
        chimePlayed = true;
      }

      if (alert.channels.browser) {
        triggerBrowserNotification(
          `هشدار قیمت ${alert.pairLabel} — $${formatAssetPrice(alert.targetPrice)}`,
          `${alert.message} (قیمت لحظه‌ای: $${formatAssetPrice(tickPrice)})`
        );
      }

      const toastId = `toast_${alert.id}_${now}`;
      const localParts: string[] = [];
      if (alert.channels.browser) localParts.push('مرورگر');
      if (alert.channels.sound) localParts.push('صدا');
      if (
        alert.serverEnabled &&
        (alert.channels.telegram || alert.channels.webhook || alert.channels.exchange)
      ) {
        localParts.push('ارسال از طریق سرور ۲۴/۷');
      } else {
        if (alert.channels.telegram) localParts.push('در حال ارسال تلگرام...');
        if (alert.channels.webhook) localParts.push('در حال ارسال وبهوک...');
        if (alert.channels.exchange) localParts.push('در حال ارسال به صرافی...');
      }

      setTriggeredAlertToasts((prevToasts) => [
        {
          id: toastId,
          alertId: alert.id,
          kind: 'price',
          pairLabel: alert.pairLabel,
          targetPrice: alert.targetPrice,
          triggeredPrice: tickPrice,
          condition: alert.condition,
          message: alert.message,
          triggeredAt: now,
          deliverySummary: localParts.join(' · '),
        },
        ...prevToasts.slice(0, 3),
      ]);

      // Only dispatch remote Telegram/Webhook/Exchange from browser if NOT already managed by the 24/7 server worker
      if (
        !alert.serverEnabled &&
        (alert.channels.telegram || alert.channels.webhook || alert.channels.exchange)
      ) {
        const inferredAction: 'buy' | 'sell' =
          alert.condition === 'crossing_down'
            ? 'sell'
            : alert.condition === 'crossing_up'
              ? 'buy'
              : tickPrice >= prevPrice
                ? 'buy'
                : 'sell';
        void dispatchRemoteAlertChannels({
          ownerKey: alertOwnerKey,
          kind: 'price',
          signalAction: inferredAction,
          pairLabel: alert.pairLabel,
          symbol: alert.symbol,
          pairId: alert.pairId,
          marketType: alert.marketType,
          chainId: alert.chainId,
          pairAddress: alert.pairAddress,
          condition: alert.condition,
          targetPrice: alert.targetPrice,
          triggeredPrice: tickPrice,
          strategyName: 'ETHLab Price Alert',
          message: alert.message,
          channels: channelsSnapshot,
          sendTelegram: alert.channels.telegram,
          sendWebhook: alert.channels.webhook,
          sendExchange: Boolean(alert.channels.exchange),
        }).then((res) => {
          const finalParts: string[] = [];
          if (alert.channels.browser) finalParts.push('مرورگر');
          if (alert.channels.sound) finalParts.push('صدا');
          if (res.error) {
            finalParts.push(`خطای ارسال: ${res.error}`);
          } else {
            if (alert.channels.telegram) {
              finalParts.push(res.telegram?.ok ? 'تلگرام ✓' : `تلگرام ✕`);
            }
            if (alert.channels.webhook) {
              finalParts.push(res.webhook?.ok ? 'وبهوک ✓' : `وبهوک ✕`);
            }
            if (alert.channels.exchange) {
              const exLabel = res.exchange?.preset || 'صرافی';
              finalParts.push(
                res.exchange?.ok
                  ? `${exLabel} ✓`
                  : `${exLabel} ✕${res.exchange?.error ? `: ${res.exchange.error.slice(0, 120)}` : ''}`
              );
            }
          }
          setTriggeredAlertToasts((prevToasts) =>
            prevToasts.map((t) => (t.id === toastId ? { ...t, deliverySummary: finalParts.join(' · ') } : t))
          );
        });
      }
    }
  }, [activePair.id, latestTick, ticker?.lastPrice]);

  // Real-time Volume & Volume Moving Average Alert Watcher for active pair & timeframe
  useEffect(() => {
    if (candles.length < 5) return;
    const candidates = priceAlertsRef.current.filter(
      (a) =>
        a.pairId === activePair.id &&
        a.active &&
        a.kind === 'volume' &&
        (a.timeframe || timeframe) === timeframe
    );
    if (candidates.length === 0) return;

    const matchedEntries: Array<{
      alert: PriceAlert;
      barTime: number;
      price: number;
      summary: string;
    }> = [];

    for (const alert of candidates) {
      const ev = evaluateVolumeAlert({
        candles,
        maType: alert.volumeMaType ?? 'sma',
        maLength: alert.volumeMaLength ?? 20,
        condition: alert.volumeCondition ?? 'vol_ma_below_value',
        threshold: alert.volumeThreshold ?? 0,
        maMultiplier: alert.volumeMaMultiplier ?? 1,
        confirmOnClose: alert.confirmOnClose ?? false,
      });
      if (!ev || !ev.triggered || ev.barTime <= 0) continue;

      const prevBarTime = lastVolumeAlertBarRef.current.get(alert.id) ?? 0;
      if (ev.barTime <= prevBarTime) continue;

      // Cooldown check for repeating alerts
      if (alert.frequency === 'every_time' && alert.lastTriggeredAt && Date.now() - alert.lastTriggeredAt < 45_000) {
        continue;
      }

      lastVolumeAlertBarRef.current.set(alert.id, ev.barTime);
      matchedEntries.push({
        alert,
        barTime: ev.barTime,
        price: ev.barClose,
        summary: ev.signalSummary,
      });
    }

    if (matchedEntries.length === 0) return;

    const now = Date.now();
    const matchedIds = new Set(matchedEntries.map((m) => m.alert.id));
    setPriceAlerts((current) =>
      current.map((a) => {
        if (!matchedIds.has(a.id)) return a;
        return {
          ...a,
          lastTriggeredAt: now,
          triggerCount: a.triggerCount + 1,
          active: a.frequency === 'once' ? false : true,
        };
      })
    );

    const channelsSnapshot = alertChannelsRef.current;
    let chimePlayed = false;

    for (const { alert, price, summary } of matchedEntries) {
      localTriggeredAtByAlertRef.current.set(alert.id, now);

      if (alert.channels.sound && !chimePlayed) {
        playAlertChime();
        chimePlayed = true;
      }

      if (alert.channels.browser) {
        triggerBrowserNotification(
          `هشدار حجم ${alert.pairLabel} (${alert.timeframe || timeframe})`,
          `${summary} — ${alert.message}`
        );
      }

      const toastId = `toast_vol_${alert.id}_${now}`;
      const localParts: string[] = [];
      if (alert.channels.browser) localParts.push('مرورگر');
      if (alert.channels.sound) localParts.push('صدا');
      if (
        alert.serverEnabled &&
        (alert.channels.telegram || alert.channels.webhook || alert.channels.exchange)
      ) {
        localParts.push('ارسال از طریق سرور ۲۴/۷');
      } else {
        if (alert.channels.telegram) localParts.push('در حال ارسال تلگرام...');
        if (alert.channels.webhook) localParts.push('در حال ارسال وبهوک...');
        if (alert.channels.exchange) localParts.push('در حال ارسال به صرافی...');
      }

      setTriggeredAlertToasts((prevToasts) => [
        {
          id: toastId,
          alertId: alert.id,
          kind: 'volume',
          pairLabel: alert.pairLabel,
          targetPrice: alert.volumeThreshold ?? 0,
          triggeredPrice: price,
          condition: 'crossing',
          signalSummary: summary,
          message: alert.message,
          triggeredAt: now,
          deliverySummary: localParts.join(' · '),
        },
        ...prevToasts.slice(0, 3),
      ]);

      if (
        !alert.serverEnabled &&
        (alert.channels.telegram || alert.channels.webhook || alert.channels.exchange)
      ) {
        void dispatchRemoteAlertChannels({
          ownerKey: alertOwnerKey,
          kind: 'volume',
          pairLabel: alert.pairLabel,
          symbol: alert.symbol,
          pairId: alert.pairId,
          marketType: alert.marketType,
          chainId: alert.chainId,
          pairAddress: alert.pairAddress,
          timeframe: alert.timeframe || timeframe,
          condition: 'crossing',
          targetPrice: alert.volumeThreshold ?? 0,
          triggeredPrice: price,
          signalSummary: summary,
          strategyName: 'ETHLab Volume Alert',
          message: alert.message,
          channels: channelsSnapshot,
          sendTelegram: alert.channels.telegram,
          sendWebhook: alert.channels.webhook,
          sendExchange: Boolean(alert.channels.exchange),
        }).then((res) => {
          const finalParts: string[] = [];
          if (alert.channels.browser) finalParts.push('مرورگر');
          if (alert.channels.sound) finalParts.push('صدا');
          if (res.error) {
            finalParts.push(`خطای ارسال: ${res.error}`);
          } else {
            if (alert.channels.telegram) finalParts.push(res.telegram?.ok ? 'تلگرام ✓' : 'تلگرام ✕');
            if (alert.channels.webhook) finalParts.push(res.webhook?.ok ? 'وبهوک ✓' : 'وبهوک ✕');
            if (alert.channels.exchange) {
              const exLabel = res.exchange?.preset || 'صرافی';
              finalParts.push(
                res.exchange?.ok
                  ? `${exLabel} ✓`
                  : `${exLabel} ✕${res.exchange?.error ? `: ${res.exchange.error.slice(0, 120)}` : ''}`
              );
            }
          }
          setTriggeredAlertToasts((prevToasts) =>
            prevToasts.map((t) => (t.id === toastId ? { ...t, deliverySummary: finalParts.join(' · ') } : t))
          );
        });
      }
    }
  }, [activePair.id, timeframe, candles]);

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
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 w-full max-w-full flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-5 py-2.5 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-xs border-b border-slate-200 dark:border-[#1E2636]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0 max-w-full">
          {/* Active Pair Selector + Explicit Search Coin / Smart Contract Button */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
            <button
              type="button"
              disabled={isGuest}
              onClick={() => setIsSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] hover:border-blue-500/60 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              title={
                isGuest
                  ? 'برای تغییر ارز، ابتدا با جیمیل یا ولت وارد شوید (VIP)'
                  : 'تغییر ارز یا جستجوی اسمارت کانترکت (Ctrl+K)'
              }
            >
              <span dir="ltr" className="text-sm font-bold text-slate-900 dark:text-white">
                {activePair.displayPair}
              </span>
              {activePair.marketType === 'mexc_futures' && (
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                  PERP
                </span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              {isGuest && <VipBadge />}
            </button>

            {(activePair.marketType === 'cex' || activePair.marketType === 'mexc_futures') && (
              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636] shrink-0"
                title="تغییر سریع چارت بین قیمت اسپات و فیوچرز MEXC"
              >
                <button
                  type="button"
                  disabled={isGuest}
                  onClick={() => {
                    if (activePair.marketType === 'cex') return;
                    const base = (activePair.baseSymbol || 'ETH').toUpperCase();
                    const quote = (activePair.quoteSymbol || 'USDT').toUpperCase();
                    handleSelectPair({
                      id: `cex:${base}${quote}`,
                      marketType: 'cex',
                      displayPair: `${base} / ${quote}`,
                      baseSymbol: base,
                      quoteSymbol: quote,
                      baseName: activePair.baseName,
                      symbol: `${base}${quote}`,
                      cexSources: ['binance', 'mexc'],
                    });
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                    activePair.marketType === 'cex'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  اسپات
                </button>
                <button
                  type="button"
                  disabled={isGuest}
                  onClick={() => {
                    if (activePair.marketType === 'mexc_futures') return;
                    const base = (activePair.baseSymbol || 'ETH').toUpperCase();
                    const quote = (activePair.quoteSymbol || 'USDT').toUpperCase();
                    handleSelectPair({
                      id: `mexc_futures:${base}_${quote}`,
                      marketType: 'mexc_futures',
                      displayPair: `${base} / ${quote}.P`,
                      baseSymbol: base,
                      quoteSymbol: quote,
                      baseName: activePair.baseName,
                      symbol: `${base}_${quote}`,
                      cexSources: ['mexc'],
                    });
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                    activePair.marketType === 'mexc_futures'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  فیوچرز MEXC
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={isGuest}
              onClick={() => setIsSearchOpen(true)}
              title={isGuest ? 'برای جستجوی ارز یا کانترکت ابتدا با جیمیل یا ولت وارد شوید (VIP)' : undefined}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/15 disabled:opacity-60 disabled:cursor-not-allowed text-blue-700 dark:text-blue-400 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>جستجوی ارز / کانترکت</span>
              {isGuest && <VipBadge />}
            </button>

            <button
              type="button"
              disabled={isGuest}
              onClick={() => {
                if (requireFeatureAccess('dex_trending', 'اسکرینر دکس ترند')) {
                  setIsTrendingOpen(true);
                }
              }}
              title={isGuest ? 'برای استفاده از دکس ترند ابتدا با جیمیل یا ولت وارد شوید (VIP)' : undefined}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15 disabled:opacity-60 disabled:cursor-not-allowed text-amber-700 dark:text-amber-400 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>دکس ترند</span>
              {isGuest ? (
                <VipBadge />
              ) : (
                isFeatureVip('dex_trending') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsDexPlusOpen(true)}
              title="فضای اختصاصی دکس پلاس · کوه نقدینگی افقی آنچین و شبیه‌ساز سود فی بازه لیکوییدیتی"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isDexPlusOpen
                  ? 'border-emerald-500 bg-emerald-600 text-white'
                  : 'border-emerald-500/45 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              <Droplets className="w-3.5 h-3.5" />
              <span>دکس پلاس</span>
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
                disabled={isGuest}
                onClick={() => void handleCopyAddress('base', resolvedBaseAddress)}
                title={
                  isGuest
                    ? 'برای کپی کانترکت با جیمیل یا ولت وارد شوید (VIP)'
                    : `کپی آدرس کانترکت ${activePair.baseSymbol}: ${resolvedBaseAddress}`
                }
                aria-label={`کپی آدرس کانترکت ${activePair.baseSymbol}`}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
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
                {isGuest && <VipBadge />}
              </button>
            )}
            {activePair.marketType === 'dex' && resolvedQuoteAddress && (
              <button
                type="button"
                disabled={isGuest}
                onClick={() => void handleCopyAddress('quote', resolvedQuoteAddress)}
                title={
                  isGuest
                    ? 'برای کپی کانترکت با جیمیل یا ولت وارد شوید (VIP)'
                    : `کپی آدرس کانترکت ${activePair.quoteSymbol}: ${resolvedQuoteAddress}`
                }
                aria-label={`کپی آدرس کانترکت ${activePair.quoteSymbol}`}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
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
                {isGuest && <VipBadge />}
              </button>
            )}
            {activePair.marketType === 'dex' && resolvedPairAddress && (
              <button
                type="button"
                disabled={isGuest}
                onClick={() => void handleCopyAddress('pair', resolvedPairAddress)}
                title={
                  isGuest
                    ? 'برای کپی کانترکت با جیمیل یا ولت وارد شوید (VIP)'
                    : `کپی آدرس کانترکت پیر (استخر): ${resolvedPairAddress}`
                }
                aria-label="کپی آدرس کانترکت پیر"
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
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
                {isGuest && <VipBadge />}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
          {isOwnerAdmin && (
            <button
              type="button"
              onClick={() => setIsAdminModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-purple-500/45 bg-purple-500/12 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              title="پنل مدیریت سایت (مخصوص مدیران)"
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>پنل مدیریت</span>
            </button>
          )}
          {!isOwnerAdmin && accessStatus?.walletCanVerifyAdmin && Boolean(connectedWallet?.provider) && (
            <button
              type="button"
              onClick={() => void handleVerifyWalletAdmin()}
              disabled={isVerifyingWalletAdmin}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-purple-500/50 bg-purple-600 hover:bg-purple-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              title={
                walletAdminError ||
                'این ولت در لیست مدیران سایت ثبت شده است — برای باز کردن پنل مدیریت، امضای تایید هویت (بدون تراکنش) انجام دهید'
              }
            >
              {isVerifyingWalletAdmin ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isVerifyingWalletAdmin ? 'در حال تایید...' : 'تایید ورود مدیر با ولت'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!connectedWallet && !requireFeatureAccess('wallet_nft', 'اتصال ولت و نمایش NFT')) return;
              setIsWalletModalOpen(true);
            }}
            title="اتصال فقط‌خواندنی به Rabby یا MetaMask برای مشاهده NFTهای ولت (بدون نیاز به امضا یا مجوز تراکنش)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              connectedWallet
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                : 'border-slate-200 dark:border-[#243047] bg-white dark:bg-[#131926] hover:bg-slate-50 dark:hover:bg-[#182032] text-slate-800 dark:text-slate-100'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            {connectedWallet ? (
              <span dir="ltr" className="font-mono-num text-[11px]">
                {connectedWallet.address.slice(0, 6)}…{connectedWallet.address.slice(-4)} · NFT
              </span>
            ) : (
              <span>اتصال ولت (NFT)</span>
            )}
            {!connectedWallet && isFeatureVip('wallet_nft') && !hasPremiumAccess && (
              <Lock className="w-3 h-3 opacity-70" />
            )}
          </button>
          {(Boolean(activeEmail) || accessStatus?.effectiveTier === 'premium') && (
            <AccessCountdownTimer
              accessStatus={accessStatus}
              onClick={() => {
                if (!hasPremiumAccess) setUpgradePromptFeature(`امکانات پرمیوم ${siteBrandName}`);
              }}
              onExpired={() => void refreshAccessStatus()}
            />
          )}
          <LanguageSwitcher />
          <AccountMenu savedScriptsCount={savedScripts.length} accessStatus={accessStatus} />
        </div>
      </header>

      {walletAdminError && (
        <div className="px-5 py-2 bg-rose-500/12 border-b border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
          <span>خطا در تایید ورود مدیر با ولت: {walletAdminError}</span>
          <button
            type="button"
            onClick={() => setWalletAdminError(null)}
            className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-medium shrink-0"
          >
            بستن
          </button>
        </div>
      )}

      {/* Main Terminal Content */}
      <main ref={chartTopRef} className="flex-1 w-full min-w-0 max-w-full flex flex-col">
        {/* Chart Controls Toolbar */}
        <div className="w-full min-w-0 max-w-full flex flex-col gap-2 px-3 sm:px-5 py-2 bg-white dark:bg-[#111622] border-b border-slate-200 dark:border-[#1E2636]">
          <div className="w-full min-w-0 max-w-full flex flex-wrap items-center gap-1">
            <MultiChartLayoutMenu
              layout={multiChartLayout}
              activePaneIndex={activePaneIndex}
              activePairLabel={activePair.displayPair}
              isProVip={isFeatureVip('multi_chart_pro')}
              hasPremiumAccess={hasPremiumAccess}
              zoomedPaneIndex={zoomedPaneIndex}
              onSelectLayout={handleSelectMultiLayout}
              onExitZoom={() => setZoomedPaneIndex(null)}
              onSyncStrategyToAll={handleSyncStrategyToAllPanes}
              onSyncTimeframeToAll={handleSyncTimeframeToAllPanes}
              onSyncStyleToAll={handleSyncStyleToAllPanes}
            />

            <button
              type="button"
              onClick={() => {
                if (!requireFeatureAccess('indicators', 'کتابخانه اندیکاتورهای تکنیکال')) return;
                setIsIndicatorsModalOpen(true);
              }}
              title="افزودن اندیکاتورهای معروف تکنیکال (بدون محدودیت تعداد)"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                activeIndicators.length > 0
                  ? 'border-blue-500/50 bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-blue-500/40 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <LineChart className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>اندیکاتورها</span>
              {activeIndicators.length > 0 && (
                <span className="font-mono-num text-[10px] xl:text-[11px] font-semibold">
                  ({activeIndicators.length})
                </span>
              )}
              {isFeatureVip('indicators') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isFloatingPineOpen && !requireFeatureAccess('pine_editor', 'ادیتور و پنجره شناور پاین‌اسکریپت')) return;
                setIsFloatingPineOpen((v) => !v);
              }}
              title="باز کردن پنجره شناور و شفاف پاین‌اسکریپت روی چارت"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isFloatingPineOpen
                  ? 'border-emerald-500/55 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 hover:text-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <Code2 className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>پاین شناور</span>
              {isFeatureVip('pine_editor') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isFloatingStrategySettingsOpen && !requireFeatureAccess('strategy_settings', 'تنظیمات استراتژی و پارامترها')) return;
                setIsFloatingStrategySettingsOpen((v) => !v);
              }}
              title="پنجره شناور تنظیمات پارامترها، بکتست زنده و آلارم استراتژی پاین"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isFloatingStrategySettingsOpen
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 hover:text-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>تنظیمات استراتژی</span>
              {isFeatureVip('strategy_settings') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={() => setIsProfilesModalOpen(true)}
              title="ذخیره و بارگذاری نامحدود پروفایل‌های تنظیمات استراتژی و چارت برای این اکانت"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isProfilesModalOpen || activeWorkspaceProfile
                  ? 'border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-blue-500/45 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <Layers className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span className="max-w-[100px] xl:max-w-[120px] truncate">
                {activeWorkspaceProfile ? activeWorkspaceProfile.name : 'پروفایل‌ها'}
              </span>
              {workspaceProfiles.length > 0 && (
                <span className="font-mono-num text-[10px] xl:text-[11px] font-semibold">
                  ({workspaceProfiles.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleBarReplay}
              title="پخش کندل‌به‌کندل چارت و بکتست زنده (Bar Replay)"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                replayActive
                  ? 'border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <Rewind className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>بکتست کندل لایو</span>
              {isFeatureVip('bar_replay') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isPriceAlertModalOpen && !requireFeatureAccess('price_alerts', 'هشدار قیمت و تلگرام')) return;
                if (!isPriceAlertModalOpen) {
                  setAlertDraftPrice(livePrice);
                  setAlertModalTab(activePairActiveAlertCount > 0 ? 'list' : 'create');
                  setAlertDraftNonce((n) => n + 1);
                }
                setIsPriceAlertModalOpen((v) => !v);
              }}
              title="مدیریت هشدار قیمت (مرورگر، تلگرام و وبهوک)"
              className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isPriceAlertModalOpen
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400'
              }`}
            >
              <Bell className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>هشدار قیمت</span>
              {activePairActiveAlertCount > 0 && (
                <span className="font-mono-num tabular-nums text-[10px] xl:text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  ({activePairActiveAlertCount})
                </span>
              )}
              {isFeatureVip('price_alerts') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!requireFeatureAccess('volume_alerts', 'هشدار حجم معاملات')) return;
                setAlertDraftPrice(livePrice);
                setAlertModalKind('volume');
                setAlertModalTab('create');
                setAlertDraftNonce((n) => n + 1);
                setIsPriceAlertModalOpen(true);
              }}
              title="تنظیم هشدار میانگین متحرک حجم (تلگرام و مرورگر)"
              className="inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
            >
              <BarChart3 className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>هشدار حجم</span>
              {isFeatureVip('volume_alerts') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
            </button>

            {chatMenuEnabled && (
              <button
                type="button"
                onClick={() => {
                  if (!requireFeatureAccess('chat_room', 'چت روم زنده معامله‌گران')) return;
                  setIsChatModalOpen(true);
                }}
                title="چت روم زنده معامله‌گران (عمومی، VIP و صندوق پیام خصوصی)"
                className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isChatModalOpen
                    ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-200 hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-400'
                }`}
              >
                <MessageSquare className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
                <span>چت روم</span>
                {isFeatureVip('chat_room') && !hasPremiumAccess && <Lock className="w-3 h-3 opacity-70" />}
              </button>
            )}

            <select
              dir="ltr"
              value={selectedTimezone}
              onChange={(e) => setSelectedTimezone(e.target.value)}
              title="Timezone"
              className="max-w-full px-1.5 py-1 xl:px-2 xl:py-1.5 text-[11px] xl:text-xs rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 font-medium"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowForexSessions((v) => !v)}
              title="نمایش سیزن‌های باز و بسته شدن سیزن‌های بازار روی چارت"
              className={`inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showForexSessions
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
              }`}
            >
              <Clock className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>سیزن‌های بازار</span>
            </button>

            <button
              type="button"
              onClick={() => setShowVolume((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showVolume
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
              }`}
            >
              <BarChart3 className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              حجم
            </button>

            <button
              type="button"
              onClick={() => setShowIndicators((v) => !v)}
              title={showIndicators ? 'مخفی کردن خطوط EMA استراتژی' : 'نمایش خطوط EMA استراتژی'}
              className={`inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showIndicators
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
              }`}
            >
              <Activity className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              EMA استراتژی
            </button>

            <button
              type="button"
              onClick={() => setShowMarkers((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showMarkers
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-500 dark:text-slate-400'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              سیگنال‌ها
            </button>

            <button
              type="button"
              onClick={() => setIsChartStyleModalOpen(true)}
              title="تنظیمات رنگ‌ها، شکل علامت‌ها و خط نقطه خروج تریل استاپ روی چارت"
              className={`inline-flex items-center gap-1 px-2 py-1 xl:px-2.5 xl:py-1.5 text-[11px] xl:text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isChartStyleModalOpen
                  ? 'border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-300 hover:border-blue-500/45 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <Palette className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
              <span>رنگ و علامت</span>
            </button>

            <button
              type="button"
              onClick={() => setFitSignal((n) => n + 1)}
              title="تنظیم خودکار نمای چارت"
              aria-label="تنظیم خودکار نمای چارت"
              className="p-1 xl:p-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <Maximize2 className="w-3 h-3 xl:w-3.5 xl:h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              title={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
              aria-label={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
              className="p-1 xl:p-1.5 rounded-md border border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {isDark ? <Sun className="w-3 h-3 xl:w-3.5 xl:h-3.5" /> : <Moon className="w-3 h-3 xl:w-3.5 xl:h-3.5" />}
            </button>
          </div>

          <div className="w-full min-w-0 max-w-full flex flex-wrap items-center gap-2">
            <div
              dir="ltr"
              className="max-w-full flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]"
              title={isGuest ? 'برای تغییر تایم‌فریم ابتدا با جیمیل یا ولت وارد شوید (VIP)' : 'تایم‌فریم چارت (ثانیه‌ای مخصوص کریپتو CEX)'}
            >
              {activePair.marketType === 'cex' && (
                <>
                  {SECONDS_TIMEFRAMES.map((tf) => (
                    <button
                      key={tf.id}
                      type="button"
                      disabled={isGuest}
                      onClick={() => setTimeframe(tf.id)}
                      title={`کندل ${tf.label} زنده (بایننس)`}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-mono-num font-medium rounded-md disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
                        timeframe === tf.id
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-blue-600/85 dark:text-blue-400/90 hover:text-blue-700 dark:hover:text-blue-300'
                      }`}
                    >
                      <span>{tf.label}</span>
                      {isGuest && <VipBadge compact />}
                    </button>
                  ))}
                  <span className="h-3.5 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                </>
              )}
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  disabled={isGuest}
                  onClick={() => setTimeframe(tf.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-mono-num font-medium rounded-md disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === tf.id
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{tf.label}</span>
                  {isGuest && <VipBadge compact />}
                </button>
              ))}
            </div>

            {(activePair.marketType === 'cex' || activePair.marketType === 'mexc_futures') && (
              <div
                dir="ltr"
                className="max-w-full flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]"
                title="تعداد کندل‌های قابل مشاهده روی چارت"
              >
                {HISTORY_DEPTHS.filter((d) => activePair.marketType === 'cex' || !d.vipOnly).map((depth) => {
                  const isVipOption = Boolean(depth.vipOnly) && isFeatureVip('deep_history_3m');
                  const isDisabledForGuest = isVipOption && isGuest;
                  return (
                    <button
                      key={depth.value}
                      type="button"
                      disabled={isDisabledForGuest}
                      title={
                        isVipOption
                          ? isGuest
                            ? 'مشاهده ۳,۰۰۰,۰۰۰ کندل مخصوص کاربران VIP است — ابتدا با جیمیل یا ولت وارد شوید'
                            : !hasPremiumAccess
                            ? 'مشاهده ۳,۰۰۰,۰۰۰ کندل مخصوص کاربران VIP است'
                            : 'تاریخچه فوق‌عمیق تا ۳,۰۰۰,۰۰۰ کندل (VIP)'
                          : `نمایش ${depth.value.toLocaleString('en-US')} کندل روی چارت`
                      }
                      onClick={() => {
                        if (isVipOption && !requireFeatureAccess('deep_history_3m', 'تاریخچه فوق‌عمیق 3,000,000 کندل (VIP)')) {
                          return;
                        }
                        setHistoryLimit(depth.value);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-mono-num font-medium rounded-md disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ${
                        historyLimit === depth.value
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>{depth.label}</span>
                      {isVipOption && <VipBadge compact />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Primary Focal Anchor: Single Full Chart OR Multi-Chart Grid (2 / 4 / 8 / 16 Simultaneous Charts) */}
        {multiChartLayout === 1 || zoomedPaneIndex !== null ? (
          <div>
            {multiChartLayout > 1 && zoomedPaneIndex !== null && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-blue-500/10 border-b border-blue-500/30 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span dir="ltr" className="font-mono-num font-bold text-blue-600 dark:text-blue-400">
                    #{activePaneIndex + 1}
                  </span>
                  <span dir="ltr" className="font-mono-num font-semibold text-slate-900 dark:text-white truncate">
                    {activePair.displayPair} · {timeframe}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    نمای تمام‌صفحه موقت (با ابزار رسم و امکانات کامل)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setZoomedPaneIndex(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>بازگشت به {multiChartLayout} چارت</span>
                </button>
              </div>
            )}
            <EthChart
              pairId={activePair.id}
              storageScopeKey={scopeKey}
              pairLabel={activePair.displayPair}
              candles={displayedCandles}
              latestTick={replayActive ? null : latestTick}
              plots={liveStrategyPreviewPlots ?? chartBacktestResult?.plots ?? []}
              markers={numberedChartMarkers}
              liveRiskLevels={settings.showRiskLevelsOnChart === true ? (chartBacktestResult?.liveRiskLevels ?? null) : null}
              replayControl={replayControl}
              showVolume={showVolume}
              showIndicators={showIndicators}
              showMarkers={showMarkers}
              isDark={isDark}
              isLoading={isLoading}
              syncProgress={syncProgress}
              error={error}
              fitSignal={fitSignal}
              focusTime={focusTime}
              focusNonce={focusNonce}
              onRetry={() => fetchHistory(activePair, timeframe, historyLimit)}
              serverDrawings={activeServerDrawings}
              onPersistDrawings={authMode === 'server' ? handlePersistServerDrawings : undefined}
              isGuestLocked={isGuest}
              remoteWindow={
                deepHistoryMeta
                  ? {
                      ...deepHistoryMeta,
                      onShiftOffset: handleShiftDeepWindow,
                    }
                  : null
              }
              activeIndicators={activeIndicators}
              onToggleIndicatorVisible={handleToggleIndicatorVisible}
              onEditIndicator={(id) => {
                setIsIndicatorsModalOpen(false);
                setFloatingSettingsId(id);
              }}
              onEditIndicatorPine={handleOpenIndicatorInPine}
              onRemoveIndicator={handleRemoveIndicator}
              onToggleStrategyOverlays={() => setShowIndicators((v) => !v)}
              priceAlerts={activePairAlerts}
              onQuickCreateAlert={handleOpenQuickAlert}
              selectedTimezone={selectedTimezone}
              showForexSessions={showForexSessions}
              timeframe={timeframe}
              chartStyle={chartStyle}
              trailingStopExits={trailingStopExits}
              livePositions={activeSymbolPositions}
              liveOpenOrders={activeSymbolOpenOrders}
              showTradeLines={chartStyle.showTradeLinesOnChart}
              tradeOverlay={quickTradeOverlayElement}
            />
          </div>
        ) : (
          <div
            className={`grid gap-1.5 p-1.5 bg-slate-100 dark:bg-[#080B12] border-b border-slate-200 dark:border-[#1E2636] ${
              multiChartLayout === 2
                ? 'grid-cols-1 xl:grid-cols-2'
                : multiChartLayout === 4
                ? 'grid-cols-1 md:grid-cols-2'
                : multiChartLayout === 8
                ? 'grid-cols-2 lg:grid-cols-4'
                : 'grid-cols-2 md:grid-cols-4'
            }`}
          >
            {multiPanes.slice(0, multiChartLayout).map((pane) => {
              const isPaneActive = pane.index === activePaneIndex;
              const useFullEthChartInGrid = isPaneActive && (multiChartLayout === 2 || multiChartLayout === 4);
              const tileHeightClass =
                multiChartLayout === 2
                  ? 'h-[450px] lg:h-[500px]'
                  : multiChartLayout === 4
                  ? 'h-[330px] lg:h-[360px]'
                  : multiChartLayout === 8
                  ? 'h-[245px]'
                  : 'h-[205px]';

              if (useFullEthChartInGrid) {
                return (
                  <div
                    key={`pane-active-${pane.index}`}
                    className="flex flex-col overflow-hidden bg-white dark:bg-[#0D121D] border border-blue-500 ring-2 ring-blue-500/35 z-[2]"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-1 border-b border-blue-500/30 bg-blue-500/12 dark:bg-blue-500/15 shrink-0 select-none">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          dir="ltr"
                          className="font-mono-num tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white shrink-0"
                        >
                          #{pane.index + 1}
                        </span>
                        <span dir="ltr" className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                          {activePair.displayPair}
                        </span>
                        <span dir="ltr" className="font-mono-num text-[10px] font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                          {timeframe}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          چارت فعال · متصل به پاین و گزارش معاملات
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!isGuest && (
                          <button
                            type="button"
                            onClick={() => setIsSearchOpen(true)}
                            title="تغییر نماد این چارت"
                            className="p-1 rounded text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setZoomedPaneIndex(pane.index)}
                          title="بزرگ‌نمایی این چارت"
                          className="p-1 rounded text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <EthChart
                      pairId={activePair.id}
                      storageScopeKey={`${scopeKey}_pane_${pane.index}`}
                      pairLabel={activePair.displayPair}
                      candles={displayedCandles}
                      latestTick={replayActive ? null : latestTick}
                      plots={liveStrategyPreviewPlots ?? chartBacktestResult?.plots ?? []}
                      markers={numberedChartMarkers}
                      liveRiskLevels={settings.showRiskLevelsOnChart === true ? (chartBacktestResult?.liveRiskLevels ?? null) : null}
                      replayControl={replayControl}
                      showVolume={showVolume}
                      showIndicators={showIndicators}
                      showMarkers={showMarkers}
                      isDark={isDark}
                      isLoading={isLoading}
                      syncProgress={syncProgress}
                      error={error}
                      fitSignal={fitSignal}
                      focusTime={focusTime}
                      focusNonce={focusNonce}
                      onRetry={() => fetchHistory(activePair, timeframe, historyLimit)}
                      serverDrawings={activeServerDrawings}
                      onPersistDrawings={authMode === 'server' ? handlePersistServerDrawings : undefined}
                      isGuestLocked={isGuest}
                      remoteWindow={
                        deepHistoryMeta
                          ? {
                              ...deepHistoryMeta,
                              onShiftOffset: handleShiftDeepWindow,
                            }
                          : null
                      }
                      activeIndicators={activeIndicators}
                      onToggleIndicatorVisible={handleToggleIndicatorVisible}
                      onEditIndicator={(id) => {
                        setIsIndicatorsModalOpen(false);
                        setFloatingSettingsId(id);
                      }}
                      onEditIndicatorPine={handleOpenIndicatorInPine}
                      onRemoveIndicator={handleRemoveIndicator}
                      onToggleStrategyOverlays={() => setShowIndicators((v) => !v)}
                      priceAlerts={activePairAlerts}
                      onQuickCreateAlert={handleOpenQuickAlert}
                      selectedTimezone={selectedTimezone}
                      showForexSessions={showForexSessions}
                      timeframe={timeframe}
                      chartStyle={chartStyle}
                      trailingStopExits={trailingStopExits}
                      customHeightClass={tileHeightClass}
                      livePositions={activeSymbolPositions}
                      liveOpenOrders={activeSymbolOpenOrders}
                      showTradeLines={chartStyle.showTradeLinesOnChart}
                      tradeOverlay={quickTradeOverlayElement}
                    />
                  </div>
                );
              }

              return (
                <MultiChartTile
                  key={`pane-tile-${pane.index}`}
                  pane={
                    isPaneActive
                      ? {
                          ...pane,
                          pair: activePair,
                          timeframe,
                          script,
                          appliedScript,
                          settings,
                          showVolume,
                          showIndicators,
                          showMarkers,
                          showForexSessions,
                          chartStyle,
                        }
                      : pane
                  }
                  isActive={isPaneActive}
                  isDark={isDark}
                  compactDensity={
                    multiChartLayout === 2
                      ? 'normal'
                      : multiChartLayout === 16
                      ? 'ultra'
                      : 'compact'
                  }
                  heightClass={tileHeightClass}
                  activeOverride={
                    isPaneActive
                      ? {
                          candles: displayedCandles,
                          latestTick: replayActive ? null : latestTick,
                          backtestResult: chartBacktestResult,
                          markers: numberedChartMarkers,
                          plots: liveStrategyPreviewPlots ?? chartBacktestResult?.plots ?? [],
                          trailingStopExits,
                          isLoading,
                          error,
                          fitSignal,
                        }
                      : null
                  }
                  onSelect={handleSelectMultiPane}
                  onChangePair={(idx) => {
                    if (idx !== activePaneIndex) {
                      handleSelectMultiPane(idx);
                    }
                    if (!isGuest) {
                      setIsSearchOpen(true);
                    }
                  }}
                  onMaximize={(idx) => {
                    if (idx !== activePaneIndex) {
                      handleSelectMultiPane(idx);
                    }
                    setZoomedPaneIndex(idx);
                  }}
                />
              );
            })}
          </div>
        )}

        {(chartStyle.showTradePositionsDock ||
          tradingBook.positions.length > 0 ||
          tradingBook.openOrders.length > 0) && (
          <LivePositionsDock
            isDark={isDark}
            positions={tradingBook.positions}
            openOrders={tradingBook.openOrders}
            history={tradingBook.history}
            quotes={realtimeQuotes}
            activeSymbol={activeTradeSymbol}
            activeFallbackPrice={livePrice}
            closingPositionId={closingPositionId}
            cancelingOrderId={cancelingOrderId}
            mexcLiveSynced={mexcLiveConnected && mexcLiveSyncedAt !== null}
            onClosePosition={handleClosePosition}
            onReversePosition={handleReversePosition}
            onCloseAllPositions={handleCloseAllPositions}
            onRemovePosition={handleRemovePosition}
            onCancelOrder={handleCancelOrder}
            onClearHistory={handleClearTradeHistory}
          />
        )}

        <ChartAppearanceModal
          open={isChartStyleModalOpen}
          onClose={() => {
            setIsChartStyleModalOpen(false);
            setChartStyleInitialTab(undefined);
          }}
          isDark={isDark}
          config={chartStyle}
          onChange={setChartStyle}
          onReset={() => setChartStyle({ ...DEFAULT_CHART_STYLE })}
          lbankConnected={lbankLiveConnected}
          mexcConnected={mexcLiveConnected}
          initialTab={chartStyleInitialTab}
        />

        {/* Dockable Strategy Editor, Custom Date Range Backtester, Statistics & Trade Log */}
        <div ref={panelSectionRef}>
          {multiChartLayout > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-slate-50 dark:bg-[#0B101B] border-b border-slate-200 dark:border-[#1E2636] text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <LayoutGrid className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="text-slate-600 dark:text-slate-300">
                  ادیتور پاین‌اسکریپت، تنظیمات و نمودار روند معاملات برای چارت فعال:
                </span>
                <span dir="ltr" className="font-mono-num font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                  #{activePaneIndex + 1} · {activePair.displayPair} · {timeframe}
                </span>
              </div>
              <div dir="ltr" className="flex flex-wrap items-center gap-1">
                {multiPanes.slice(0, multiChartLayout).map((p) => {
                  const sel = p.index === activePaneIndex;
                  return (
                    <button
                      key={`jump-pane-${p.index}`}
                      type="button"
                      onClick={() => handleSelectMultiPane(p.index)}
                      title={`انتخاب چارت #${p.index + 1} (${p.pair.displayPair})`}
                      className={`px-2 py-0.5 rounded font-mono-num tabular-nums text-[11px] font-semibold border transition-colors cursor-pointer ${
                        sel
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-[#111726] border-slate-200 dark:border-[#1E2636] text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400'
                      }`}
                    >
                      #{p.index + 1} {p.pair.baseSymbol}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <StrategyPanel
            activePair={activePair}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            backtestMode={backtestMode}
            onBacktestModeChange={(nextMode) => {
              if (nextMode === 'range' && !requireFeatureAccess('range_backtest', 'بکتست بازه تاریخ دستی')) return;
              setBacktestMode(nextMode);
            }}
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
            savedScripts={savedScripts}
            activeSavedScriptId={activeSavedScriptId}
            onSelectSavedScript={handleSelectSavedScript}
            onSaveScript={handleSaveScript}
            onRenameSavedScript={handleRenameSavedScript}
            onDeleteSavedScript={handleDeleteSavedScript}
            onNewBlankScript={handleNewBlankScript}
            isSavingScript={isSavingScript}
            saveStatus={saveStatus}
            saveError={saveError}
            userEmail={activeEmail}
            onSignInGoogle={() => openAuthModal('login')}
            guestImportCount={guestScriptsToImport.length}
            onImportGuestScripts={handleImportGuestScripts}
            isGuestLocked={isGuest}
            editingIndicator={editingIndicatorSession}
            onChangeIndicatorPineCode={handleChangeIndicatorPineCode}
            onResetIndicatorPineCode={handleResetIndicatorPineCode}
            onExitIndicatorPineEdit={handleExitIndicatorPineEdit}
            isLiveBacktestMode={isLiveBacktestMode}
            isDeepBacktestRunning={isDeepBacktestRunning}
            activeCandleCount={activeHistorySpan}
            hasPendingBacktest={hasPendingBacktest}
            liveStrategyError={liveStrategyError}
            onOpenFloatingPine={() => {
              if (!requireFeatureAccess('pine_editor', 'ادیتور و پنجره شناور پاین‌اسکریپت')) return;
              setIsFloatingPineOpen(true);
            }}
            onOpenStrategySettings={() => {
              if (!requireFeatureAccess('strategy_settings', 'تنظیمات استراتژی و پارامترها')) return;
              setIsFloatingStrategySettingsOpen(true);
            }}
            onOpenScriptCatalog={() => setIsFloatingScriptCatalogOpen((v) => !v)}
            catalogScripts={publishedCatalogScripts}
            activeCatalogScriptId={activeCatalogScriptId}
            onSelectCatalogScript={handleSelectCatalogScript}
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

      {/* Dedicated Full-Screen DEX Plus Workspace (On-Chain Liquidity Mountain + LP Fee Range Simulator) */}
      <DexPlusWorkspace
        isOpen={isDexPlusOpen}
        isDark={isDark}
        isAdmin={isOwnerAdmin}
        connectedWallet={connectedWallet}
        onOpenWalletModal={() => setIsWalletModalOpen(true)}
        activePair={activePair}
        onClose={() => setIsDexPlusOpen(false)}
        onOpenOnMainChart={handleSelectPair}
      />

      {/* Built-In Gmail Login / Sign-Up & Google Account Modal */}
      <AuthModal
        onOpenGuestSupport={() => {
          setChatGuestSupportMode(true);
          setIsChatModalOpen(true);
        }}
      />

      {/* Read-Only DEX Wallet (Rabby / MetaMask) NFT Viewer Modal */}
      <WalletNftModal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        connectedWallet={connectedWallet}
        onWalletConnected={handleWalletConnected}
        onWalletDisconnected={() => {
          setWalletAdminError(null);
          setConnectedWallet(null);
          setIsAdminModalOpen(false);
          void apiLogoutWalletAdmin().finally(() => {
            void refreshAccessStatus(null);
          });
        }}
      />

      {/* Admin Management Panel (Owner, Added Admin Gmails, and Verified Admin Wallets) */}
      {isOwnerAdmin && (
        <AdminPanelModal
          isOpen={isAdminModalOpen}
          onClose={() => setIsAdminModalOpen(false)}
          onAccessUpdated={() => void refreshAccessStatus()}
          onSiteSettingsUpdated={(saved) => {
            setSiteSettings(saved);
            applySiteSeoToDocument(saved);
          }}
          onCatalogUpdated={() => void refreshPineCatalog()}
          onLoadScript={(code) => {
            setEditingPineIndicatorId(null);
            setActiveSavedScriptId(null);
            setActiveCatalogScriptId(null);
            setScript(code);
            setAppliedScript(code);
            setSaveError(null);
            setIsAdminModalOpen(false);
          }}
        />
      )}

      {/* Famous Technical Indicators Library Modal (unlimited total, 1 of each) */}
      <IndicatorsModal
        open={isIndicatorsModalOpen}
        onClose={() => setIsIndicatorsModalOpen(false)}
        activeIndicators={activeIndicators}
        onToggleIndicator={handleToggleIndicator}
        onToggleVisible={handleToggleIndicatorVisible}
        onUpdateParams={handleUpdateIndicatorParams}
        onResetParams={handleResetIndicatorParams}
        onClearAll={handleClearAllIndicators}
        onOpenFloatingSettings={(id) => setFloatingSettingsId(id)}
        onEditIndicatorPine={handleOpenIndicatorInPine}
      />

      {/* Draggable Floating Real-Time Indicator Settings Window */}
      <IndicatorSettingsFloat
        config={floatingIndicatorConfig}
        onClose={() => setFloatingSettingsId(null)}
        onUpdateParams={handleUpdateIndicatorParams}
        onUpdateStyle={handleUpdateIndicatorStyle}
        onToggleVisible={handleToggleIndicatorVisible}
        onReset={handleResetIndicatorParams}
        onRemove={handleRemoveIndicator}
        onEditPine={handleOpenIndicatorInPine}
      />

      {/* Draggable, Resizable, Translucent Floating Pine Script Editor */}
      <FloatingPineEditor
        open={isFloatingPineOpen}
        onClose={() => setIsFloatingPineOpen(false)}
        isDark={isDark}
        isGuestLocked={isGuest}
        script={script}
        onScriptChange={setScript}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        savedScripts={savedScripts}
        activeSavedScriptId={activeSavedScriptId}
        onSelectSavedScript={handleSelectSavedScript}
        onSaveQuick={() => {
          void handleSaveScript({
            name: activeSavedScript?.name || extractStrategyNameFromPine(script),
            saveAsNew: !activeSavedScript,
          });
        }}
        isSavingScript={isSavingScript}
        saveStatus={saveStatus}
        isLiveBacktestMode={isLiveBacktestMode}
        activeCandleCount={activeHistorySpan}
        hasPendingBacktest={hasPendingBacktest}
        isRangeRunning={isRangeRunning}
        liveStrategyError={liveStrategyError}
        result={activeResult}
        onRunBacktest={handleRunBacktestFromFloat}
        onOpenFullMetrics={() => handleNavJump('metrics')}
        editingIndicator={editingIndicatorSession}
        onChangeIndicatorPineCode={handleChangeIndicatorPineCode}
        onResetIndicatorPineCode={handleResetIndicatorPineCode}
        onExitIndicatorPineEdit={handleExitIndicatorPineEdit}
        onOpenStrategySettings={() => {
          if (!requireFeatureAccess('strategy_settings', 'تنظیمات استراتژی و پارامترها')) return;
          setIsFloatingStrategySettingsOpen(true);
        }}
        catalogScripts={publishedCatalogScripts}
        activeCatalogScriptId={activeCatalogScriptId}
        onSelectCatalogScript={handleSelectCatalogScript}
      />

      {/* Draggable Non-Closing Floating Strategy & Indicator Catalog Window (Free, VIP, Indicators & Personal) */}
      <FloatingScriptCatalogModal
        open={isFloatingScriptCatalogOpen}
        onClose={() => setIsFloatingScriptCatalogOpen(false)}
        isDark={isDark}
        isGuestLocked={isGuest}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        catalogScripts={publishedCatalogScripts}
        activeCatalogScriptId={activeCatalogScriptId}
        onSelectCatalogScript={handleSelectCatalogScript}
        savedScripts={savedScripts}
        activeSavedScriptId={activeSavedScriptId}
        onSelectSavedScript={handleSelectSavedScript}
        onRenameSavedScript={handleRenameSavedScript}
        onDeleteSavedScript={handleDeleteSavedScript}
        onNewBlankScript={handleNewBlankScript}
        activeIndicators={activeIndicators}
        onToggleIndicator={handleToggleIndicator}
        result={activeResult}
      />

      {/* Draggable Floating Pine Strategy Settings (Auto-Detected Intervals + Live Backtest + Alerts/Exchange) */}
      <FloatingPineStrategyModal
        open={isFloatingStrategySettingsOpen}
        onClose={() => setIsFloatingStrategySettingsOpen(false)}
        isDark={isDark}
        isGuestLocked={isGuest}
        activePair={activePair}
        activeTimeframe={timeframe}
        currentPrice={livePrice}
        script={script}
        onScriptChange={setScript}
        strategyName={
          activeSavedScript?.name ||
          publishedCatalogScripts.find((s) => s.id === activeCatalogScriptId)?.name ||
          STRATEGY_PRESETS.find((p) => p.id === activePresetId)?.name ||
          extractStrategyNameFromPine(script)
        }
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        savedScripts={savedScripts}
        activeSavedScriptId={activeSavedScriptId}
        onSelectSavedScript={handleSelectSavedScript}
        catalogScripts={publishedCatalogScripts}
        activeCatalogScriptId={activeCatalogScriptId}
        onSelectCatalogScript={handleSelectCatalogScript}
        onSavePermanent={async () => {
          await handleSaveScript({
            name: activeSavedScript?.name || extractStrategyNameFromPine(script),
            saveAsNew: !activeSavedScript,
          });
        }}
        isSavingScript={isSavingScript}
        saveStatus={saveStatus}
        onOpenCodeEditor={() => {
          if (!requireFeatureAccess('pine_editor', 'ادیتور و پنجره شناور پاین‌اسکریپت')) return;
          setIsFloatingPineOpen(true);
        }}
        settings={settings}
        onSettingsChange={setSettings}
        result={activeResult}
        isLiveBacktestMode={isLiveBacktestMode}
        hasPendingBacktest={hasPendingBacktest}
        isRangeRunning={isRangeRunning}
        liveStrategyError={liveStrategyError}
        onRunBacktest={handleRunBacktestFromFloat}
        alerts={priceAlerts}
        channels={alertChannels}
        alertOwnerKey={alertOwnerKey}
        serverTelegramConfigured={serverTelegramConfigured}
        onUpdateChannels={setAlertChannels}
        onAddAlert={handleAddPriceAlert}
        onToggleAlert={handleTogglePriceAlert}
        onToggleAlertExchange={handleToggleAlertExchange}
        onDeleteAlert={handleDeletePriceAlert}
        onTestBrowserAlert={handleTestBrowserAlert}
        onOpenFullAlertChannels={() => {
          if (!requireFeatureAccess('price_alerts', 'هشدار قیمت و تلگرام')) return;
          setAlertModalTab('channels');
          setAlertModalKind('pine');
          setAlertDraftNonce((n) => n + 1);
          setIsPriceAlertModalOpen(true);
        }}
        walletAddress={connectedWallet?.address ?? null}
        hasPremium={hasPremiumAccess}
        isOptimizerVipLocked={isFeatureVip('strategy_optimizer') && !hasPremiumAccess}
        onRequireOptimizerAccess={() =>
          requireFeatureAccess('strategy_optimizer', 'بهینه‌ساز خودکار پارامترهای استراتژی (سرور)')
        }
        onRequireVipForCandles={() =>
          setUpgradePromptFeature('تست بهینه‌ساز بیش از ۵٬۰۰۰ کندل (تا ۳٬۰۰۰٬۰۰۰ کندل VIP)')
        }
        onOpenProfiles={() => setIsProfilesModalOpen(true)}
        profilesCount={workspaceProfiles.length}
      />

      {/* Unlimited Per-Account Strategy & Chart Profiles Modal */}
      <WorkspaceProfilesModal
        open={isProfilesModalOpen}
        isDark={isDark}
        accountLabel={
          serverUser?.email ||
          user?.email ||
          (connectedWallet?.address ? truncateAddress(connectedWallet.address) : 'مهمان (لوکال)')
        }
        profiles={workspaceProfiles}
        activeProfileId={activeProfileId}
        currentSummary={{
          pairLabel: activePair.displayPair,
          timeframe,
          strategyName: currentStrategyDisplayName,
          indicatorsCount: activeIndicators.length,
          settings,
          activePair,
        }}
        onClose={() => setIsProfilesModalOpen(false)}
        onCreateProfile={handleCreateWorkspaceProfile}
        onLoadProfile={handleLoadWorkspaceProfile}
        onUpdateProfileFromCurrent={handleUpdateWorkspaceProfile}
        onRenameProfile={handleRenameWorkspaceProfile}
        onDeleteProfile={handleDeleteWorkspaceProfile}
        onExportBackup={handleExportProfilesBackup}
        onImportBackupFile={handleImportProfilesBackup}
      />

      {/* Draggable Floating 24/7 Price, Oscillator & Pine Script Alert Window */}
      <FloatingPriceAlertModal
        open={isPriceAlertModalOpen}
        onClose={() => setIsPriceAlertModalOpen(false)}
        isDark={isDark}
        activePair={activePair}
        activeTimeframe={timeframe}
        currentPrice={livePrice}
        candles={candles}
        draftPrice={alertDraftPrice}
        draftNonce={alertDraftNonce}
        initialTab={alertModalTab}
        initialKind={alertModalKind}
        alerts={priceAlerts}
        channels={alertChannels}
        alertOwnerKey={alertOwnerKey}
        serverTelegramConfigured={serverTelegramConfigured}
        serverWorkerActive={serverWorkerActive}
        activeIndicators={activeIndicators}
        activePineScript={script}
        activePineName={
          activeSavedScript?.name ||
          STRATEGY_PRESETS.find((p) => p.id === activePresetId)?.name ||
          extractStrategyNameFromPine(script)
        }
        activePineAllowShort={settings.allowShort}
        activePineBacktestSettings={settings}
        savedScripts={savedScripts}
        onAddAlert={handleAddPriceAlert}
        onToggleAlert={handleTogglePriceAlert}
        onToggleAlertExchange={handleToggleAlertExchange}
        onRearmAlert={handleRearmPriceAlert}
        onDeleteAlert={handleDeletePriceAlert}
        onUpdateChannels={setAlertChannels}
        onTestBrowserAlert={handleTestBrowserAlert}
      />

      {/* Triggered Alert Toast Stack */}
      {triggeredAlertToasts.length > 0 && (
        <div
          dir="rtl"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[min(370px,calc(100vw-24px))]"
        >
          {triggeredAlertToasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl border p-3 shadow-xl backdrop-blur-md flex items-start justify-between gap-2.5 ${
                isDark
                  ? 'bg-slate-900/95 border-amber-500/50 text-slate-100'
                  : 'bg-white/95 border-amber-400 text-slate-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <BellRing className={`w-4 h-4 mt-0.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-600'}`} />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12px] font-bold">
                      {toast.kind === 'pine'
                        ? 'سیگنال پاین‌اسکریپت'
                        : toast.kind === 'oscillator'
                          ? 'هشدار اسیلاتور'
                          : toast.kind === 'volume'
                            ? 'هشدار حجم'
                            : 'هشدار قیمت فعال شد'}
                    </span>
                    <span dir="ltr" className="text-[11px] font-mono-num font-semibold text-amber-500">
                      {toast.pairLabel}
                    </span>
                  </div>
                  <p className={`text-[11.5px] leading-snug ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                    {toast.signalSummary || toast.message}
                  </p>
                  <div className={`text-[10.5px] flex items-center gap-2 flex-wrap ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    <span dir="ltr" className="font-mono-num tabular-nums">
                      {toast.kind === 'price' || !toast.kind
                        ? `هدف: $${formatAssetPrice(toast.targetPrice)} | لحظه‌ای: $${formatAssetPrice(toast.triggeredPrice)}`
                        : `قیمت کندل: $${formatAssetPrice(toast.triggeredPrice)}`}
                    </span>
                    {(toast.kind === 'price' || !toast.kind) && (
                      <>
                        <span>•</span>
                        <span>{getConditionLabelFa(toast.condition)}</span>
                      </>
                    )}
                  </div>
                  {toast.deliverySummary && (
                    <p
                      className={`text-[10px] break-words ${
                        toast.deliverySummary.includes('✕') || toast.deliverySummary.includes('خطا')
                          ? isDark
                            ? 'text-rose-400 font-semibold'
                            : 'text-rose-600 font-semibold'
                          : isDark
                            ? 'text-emerald-400'
                            : 'text-emerald-700'
                      }`}
                    >
                      {toast.deliverySummary}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setTriggeredAlertToasts((prev) => prev.filter((item) => item.id !== toast.id))
                }
                aria-label="بستن اعلان"
                className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                  isDark ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Free -> Premium Upgrade & 7-Day Trial / Token-Gate Modal */}
      <PremiumUpgradeModal
        isOpen={upgradePromptFeature !== null}
        featureName={upgradePromptFeature || 'امکانات پرمیوم'}
        accessStatus={accessStatus}
        onClose={() => setUpgradePromptFeature(null)}
        onOpenAuth={() => openAuthModal('login')}
        onOpenWallet={() => setIsWalletModalOpen(true)}
      />

      <ChatRoomModal
        isOpen={isChatModalOpen}
        onClose={() => {
          setIsChatModalOpen(false);
          setChatGuestSupportMode(false);
        }}
        walletAddress={connectedWallet?.address ?? null}
        guestSupportMode={chatGuestSupportMode}
        onAccessUpdated={() => void refreshAccessStatus()}
        onRequestSignIn={() => {
          setIsChatModalOpen(false);
          setChatGuestSupportMode(false);
          openAuthModal('login');
        }}
      />
    </div>
  );
}
