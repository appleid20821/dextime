import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request } from 'express';
import type { BacktestSettings, Candle, Timeframe, TrailingStopType } from '../types/market.ts';
import {
  evaluateOscillatorAlert,
  evaluatePineAlert,
  evaluateVolumeAlert,
  isSupportedAlertOscillator,
  isValidVolumeAlertCondition,
  type OscillatorAlertCondition,
  type PineSignalFilter,
  type VolumeAlertCondition,
  type VolumeMaType,
} from '../lib/alertEvaluators.ts';
import {
  deliverAlertNotifications,
  getClientIp,
  TELEGRAM_CHAT_ID_REGEX,
  TELEGRAM_TOKEN_REGEX,
  validatePublicWebhookUrl,
} from './alertDispatch.ts';
import { getApiSecret } from './apiRegistry.ts';
import { hasLBankCredentials } from './lbankApi.ts';
import { hasMexcCredentials } from './mexcApi.ts';
import {
  clampLimitOffsetPct,
  isValidExchangePresetId,
  normalizeExchangeOrderType,
  renderExchangeWebhookPayload,
  type ExchangeOrderType,
  type ExchangeWebhookPresetId,
} from '../lib/exchangeWebhooks.ts';

const POLL_INTERVAL_MS = 2_500;
const MAX_ALERTS_PER_OWNER = 25;
const MAX_GLOBAL_ALERTS = 300;
const MAX_EVENTS_PER_OWNER = 40;
const MUTATION_WINDOW_MS = 60_000;
const MUTATION_MAX_PER_MIN = 45;

const VALID_TIMEFRAMES = new Set<Timeframe>([
  '1s',
  '5s',
  '10s',
  '15s',
  '30s',
  '45s',
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '1d',
  '1w',
]);
const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{3,96}$/;
const SAFE_SYMBOL_RE = /^[A-Z0-9_]{2,28}$/;
const SAFE_CHAIN_RE = /^[a-z0-9-]{2,32}$/;
const SAFE_ADDR_RE = /^[a-zA-Z0-9_-]{10,128}$/;

export interface AlertMarketDescriptor {
  marketType: 'cex' | 'mexc_futures' | 'dex' | 'forex';
  symbol: string;
  chainId?: string;
  pairAddress?: string;
}

export interface AlertEngineMarketBridge {
  fetchLivePrice: (market: AlertMarketDescriptor) => Promise<number | null>;
  fetchRecentCandles: (market: AlertMarketDescriptor, timeframe: Timeframe, limit: number) => Promise<Candle[]>;
  fetchLatestCandles?: (market: AlertMarketDescriptor, timeframe: Timeframe) => Promise<Candle[]>;
}

interface StoredServerAlert {
  id: string;
  ownerHash: string;
  kind: 'price' | 'oscillator' | 'pine' | 'volume';
  pairId: string;
  pairLabel: string;
  marketType: 'cex' | 'mexc_futures' | 'dex' | 'forex';
  symbol: string;
  chainId?: string;
  pairAddress?: string;
  timeframe: Timeframe;
  // Price
  targetPrice: number;
  condition: 'crossing' | 'crossing_up' | 'crossing_down';
  lastObservedPrice?: number;
  // Oscillator
  oscillatorId?: string;
  oscillatorParams?: Record<string, number>;
  oscillatorCondition?: OscillatorAlertCondition;
  oscillatorThreshold?: number;
  // Pine Script
  pineSignal?: PineSignalFilter;
  pineScript?: string;
  pineName?: string;
  pineAllowShort?: boolean;
  pineBacktestSettings?: Partial<BacktestSettings>;
  // Volume / Volume MA
  volumeMaType?: VolumeMaType;
  volumeMaLength?: number;
  volumeCondition?: VolumeAlertCondition;
  volumeThreshold?: number;
  volumeMaMultiplier?: number;
  confirmOnClose: boolean;
  // Lifecycle & delivery
  frequency: 'once' | 'every_time';
  message: string;
  active: boolean;
  channels: {
    browser: boolean;
    sound: boolean;
    telegram: boolean;
    webhook: boolean;
    exchange?: boolean;
  };
  telegramBotTokenEnc?: string;
  telegramChatId?: string;
  webhookUrl?: string;
  webhookSecretEnc?: string;
  exchangePresetId?: ExchangeWebhookPresetId;
  exchangeWebhookUrl?: string;
  exchangeSignalTokenEnc?: string;
  exchangeBotId?: string;
  exchangeSymbolOverride?: string;
  exchangeOrderSize?: string;
  exchangeBuyOrderType?: ExchangeOrderType;
  exchangeSellOrderType?: ExchangeOrderType;
  exchangeLimitOffsetPct?: number;
  exchangeTemplate?: string;
  createdAt: number;
  lastTriggeredAt?: number;
  lastTriggeredBarTime?: number;
  triggeredEventKeys?: string[];
  lastSignalSummary?: string;
  lastDeliverySummary?: string;
  lastCheckedAt?: number;
  lastEvalError?: string;
  triggerCount: number;
}

interface StoredServerEvent {
  id: string;
  ownerHash: string;
  alertId: string;
  kind: 'price' | 'oscillator' | 'pine' | 'volume';
  pairLabel: string;
  timeframe?: Timeframe;
  targetPrice: number;
  triggeredPrice: number;
  signalSummary: string;
  message: string;
  triggeredAt: number;
  deliverySummary?: string;
}

interface AlertStoreFile {
  version: 1;
  alerts: StoredServerAlert[];
  events: StoredServerEvent[];
}

const mutationRateBuckets = new Map<string, number[]>();

function checkMutationRate(ip: string): boolean {
  const now = Date.now();
  const prev = mutationRateBuckets.get(ip) ?? [];
  const fresh = prev.filter((t) => now - t < MUTATION_WINDOW_MS);
  if (fresh.length >= MUTATION_MAX_PER_MIN) {
    mutationRateBuckets.set(ip, fresh);
    return false;
  }
  fresh.push(now);
  mutationRateBuckets.set(ip, fresh);
  return true;
}

function hashOwnerKey(rawKey: string): string {
  return crypto.createHash('sha256').update(`ethlab_alert_owner_v1:${rawKey}`).digest('hex');
}

function readOwnerHash(req: Request): string | null {
  const header = req.headers['x-alert-owner-key'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return null;
  return hashOwnerKey(trimmed);
}

function getOrCreateEncryptionKey(cacheDir: string): Buffer {
  const envKey = (process.env.ALERT_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const keyPath = path.join(cacheDir, '.alert-key');
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, fresh.toString('hex'), { mode: 0o600 });
    return fresh;
  } catch {
    return crypto.createHash('sha256').update(`fallback:${cacheDir}`).digest();
  }
}

function encryptSecret(plain: string, key: Buffer): string {
  const trimmed = plain.trim();
  if (!trimmed) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptSecret(encoded: string | undefined, key: Buffer): string {
  if (!encoded) return '';
  try {
    const parts = encoded.split('.');
    if (parts.length !== 3) return '';
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function writeJsonAtomic(targetPath: string, data: unknown): void {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
}

const VALID_TRAILING_TYPES = new Set<TrailingStopType>([
  'percent',
  'atr',
  'swing',
  'step',
  'parabolic',
]);

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizePineBacktestSettings(
  raw: unknown,
  fallbackAllowShort: boolean
): Partial<BacktestSettings> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const tradeDirection =
    src.tradeDirection === 'long_only' || src.tradeDirection === 'short_only' || src.tradeDirection === 'both'
      ? src.tradeDirection
      : fallbackAllowShort
        ? 'both'
        : 'long_only';
  const allowShort = tradeDirection !== 'long_only';
  const trailingStopType: TrailingStopType =
    typeof src.trailingStopType === 'string' && VALID_TRAILING_TYPES.has(src.trailingStopType as TrailingStopType)
      ? (src.trailingStopType as TrailingStopType)
      : 'percent';

  return {
    initialCapital: clampNum(src.initialCapital, 10, 100_000_000, 10_000),
    positionSizeMode: src.positionSizeMode === 'fixed_usd' ? 'fixed_usd' : 'percent',
    positionSizePct: clampNum(src.positionSizePct, 1, 100, 100),
    positionSizeUsd: clampNum(src.positionSizeUsd, 1, 100_000_000, 1000),
    compoundProfit: typeof src.compoundProfit === 'boolean' ? src.compoundProfit : true,
    liquidationEnabled: Boolean(src.liquidationEnabled),
    leverage: Math.round(clampNum(src.leverage, 1, 125, 10)),
    marginMode: src.marginMode === 'cross' ? 'cross' : 'isolated',
    commissionPct: clampNum(src.commissionPct, 0, 5, 0.05),
    stopLossPct: clampNum(src.stopLossPct, 0, 99, 0),
    takeProfitPct: clampNum(src.takeProfitPct, 0, 1000, 0),
    allowShort,
    tradeDirection,
    reverseSignals: Boolean(src.reverseSignals),
    stopLossEnabled: typeof src.stopLossEnabled === 'boolean' ? src.stopLossEnabled : undefined,
    takeProfitEnabled: typeof src.takeProfitEnabled === 'boolean' ? src.takeProfitEnabled : undefined,
    trailingStopEnabled: Boolean(src.trailingStopEnabled),
    trailingStopType,
    trailingStopPct: clampNum(src.trailingStopPct, 0.05, 80, 2.0),
    trailingActivationPct: clampNum(src.trailingActivationPct, 0, 500, 0),
    trailingAtrPeriod: Math.round(clampNum(src.trailingAtrPeriod, 2, 200, 14)),
    trailingAtrMult: clampNum(src.trailingAtrMult, 0.2, 20, 2.5),
    trailingSwingLookback: Math.round(clampNum(src.trailingSwingLookback, 2, 200, 10)),
    trailingStepPct: clampNum(src.trailingStepPct, 0.05, 50, 1.0),
    trailingSarStep: clampNum(src.trailingSarStep, 0.002, 0.2, 0.02),
    trailingSarMax: clampNum(src.trailingSarMax, 0.01, 0.5, 0.2),
  };
}

function getTimeframeSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1s':
      return 1;
    case '5s':
      return 5;
    case '10s':
      return 10;
    case '15s':
      return 15;
    case '30s':
      return 30;
    case '45s':
      return 45;
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '30m':
      return 1800;
    case '1h':
      return 3600;
    case '4h':
      return 14_400;
    case '1d':
      return 86_400;
    case '1w':
      return 604_800;
    default:
      return 900;
  }
}

function getCandleCacheTtlMs(tf: Timeframe, hasPineAlerts: boolean): number {
  if (tf.endsWith('s')) return 2_500;
  if (hasPineAlerts) {
    return tf === '1m' ? 8_000 : 15_000;
  }
  if (tf === '1m') return 14_000;
  if (tf === '5m' || tf === '15m') return 24_000;
  return 45_000;
}

function buildMarketKey(m: AlertMarketDescriptor): string {
  if (m.marketType === 'dex') {
    return `dex:${(m.chainId || '').toLowerCase()}:${(m.pairAddress || '').toLowerCase()}`;
  }
  if (m.marketType === 'forex') {
    return `forex:${m.symbol.toUpperCase()}`;
  }
  if (m.marketType === 'mexc_futures') {
    return `mexc_futures:${m.symbol.toUpperCase()}`;
  }
  return `cex:${m.symbol.toUpperCase()}`;
}

function parseSymbolFromPairId(
  pairId: string,
  fallbackSymbol?: string,
  marketType?: 'cex' | 'mexc_futures' | 'dex' | 'forex'
): string {
  if (fallbackSymbol && SAFE_SYMBOL_RE.test(fallbackSymbol.toUpperCase())) {
    return fallbackSymbol.toUpperCase();
  }
  if (marketType === 'mexc_futures' || /^mexc_futures:/i.test(pairId)) {
    const stripped = pairId.replace(/^mexc_futures:/i, '').replace(/[^A-Z0-9_]/gi, '').toUpperCase();
    return SAFE_SYMBOL_RE.test(stripped) ? stripped : 'ETH_USDT';
  }
  const stripped = pairId.replace(/^(cex|forex):/i, '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return SAFE_SYMBOL_RE.test(stripped) ? stripped : 'ETHUSDT';
}

export function registerAlertEngine(
  app: Express,
  cacheDir: string,
  marketBridge: AlertEngineMarketBridge
): { stop: () => void } {
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  const storePath = path.join(cacheDir, 'server-alerts.json');
  const encKey = getOrCreateEncryptionKey(cacheDir);

  let alerts: StoredServerAlert[] = [];
  let events: StoredServerEvent[] = [];

  // Load persisted server alerts on startup (survives restarts!)
  try {
    if (fs.existsSync(storePath)) {
      const raw = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<AlertStoreFile>;
      if (Array.isArray(raw.alerts)) alerts = raw.alerts.slice(0, MAX_GLOBAL_ALERTS);
      if (Array.isArray(raw.events)) events = raw.events.slice(0, 600);
    }
  } catch {
    alerts = [];
    events = [];
  }

  const persistStore = () => {
    try {
      const payload: AlertStoreFile = {
        version: 1,
        alerts: alerts.slice(0, MAX_GLOBAL_ALERTS),
        events: events.slice(0, 600),
      };
      writeJsonAtomic(storePath, payload);
    } catch {
      // ignore disk errors
    }
  };

  // Candle cache to avoid hammering exchanges on multi-alert ticks
  const candleCache = new Map<string, { fetchedAt: number; candles: Candle[] }>();

  let isTickRunning = false;

  const fireServerAlert = async (
    alert: StoredServerAlert,
    triggeredPrice: number,
    signalSummary: string,
    barTime?: number,
    signalAction?: 'buy' | 'sell',
    meta?: {
      isExit?: boolean;
      exitReason?: string;
      closedDirection?: 'long' | 'short';
      isIntrabarExit?: boolean;
      eventKey?: string;
      updateClosedBarTime?: boolean;
    }
  ) => {
    const now = Date.now();
    alert.lastTriggeredAt = now;
    if (barTime && meta?.updateClosedBarTime !== false) {
      alert.lastTriggeredBarTime = Math.max(alert.lastTriggeredBarTime ?? 0, barTime);
    }
    if (meta?.eventKey) {
      const keys = Array.isArray(alert.triggeredEventKeys) ? [...alert.triggeredEventKeys] : [];
      if (!keys.includes(meta.eventKey)) {
        keys.push(meta.eventKey);
        alert.triggeredEventKeys = keys.slice(-30);
      }
    }
    alert.lastSignalSummary = signalSummary;
    alert.triggerCount += 1;
    if (alert.frequency === 'once') {
      alert.active = false;
    }

    const botToken = decryptSecret(alert.telegramBotTokenEnc, encKey);
    const webhookSecret = decryptSecret(alert.webhookSecretEnc, encKey);
    const exchangeSignalToken = decryptSecret(alert.exchangeSignalTokenEnc, encKey);

    let deliverySummary = 'ثبت در سرور ۲۴/۷';
    if (alert.channels.telegram || alert.channels.webhook || alert.channels.exchange) {
      const delivery = await deliverAlertNotifications({
        ownerHash: alert.ownerHash,
        fromServerWorker: true,
        kind: alert.kind,
        pairLabel: alert.pairLabel,
        pairId: alert.pairId,
        marketType: alert.marketType,
        symbol: alert.symbol,
        chainId: alert.chainId,
        pairAddress: alert.pairAddress,
        timeframe: alert.kind === 'price' ? undefined : alert.timeframe,
        condition: alert.condition,
        targetPrice: alert.targetPrice,
        triggeredPrice,
        signalAction,
        isExit: meta?.isExit,
        exitReason: meta?.exitReason,
        closedDirection: meta?.closedDirection,
        isIntrabarExit: meta?.isIntrabarExit,
        strategyName: alert.pineName || (alert.oscillatorId ? alert.oscillatorId.toUpperCase() : 'ETHLab Alert'),
        signalSummary,
        message: alert.message,
        telegram: alert.channels.telegram
          ? {
              enabled: true,
              botToken: botToken || undefined,
              chatId: alert.telegramChatId,
            }
          : { enabled: false },
        webhook: alert.channels.webhook
          ? {
              enabled: true,
              url: alert.webhookUrl,
              secret: webhookSecret || undefined,
            }
          : { enabled: false },
        exchangeWebhook: alert.channels.exchange
          ? {
              enabled: true,
              presetId: alert.exchangePresetId ?? 'okx',
              url: alert.exchangeWebhookUrl,
              signalToken: exchangeSignalToken || undefined,
              botId: alert.exchangeBotId,
              symbolOverride: alert.exchangeSymbolOverride,
              orderSize: alert.exchangeOrderSize,
              buyOrderType: alert.exchangeBuyOrderType ?? 'market',
              sellOrderType: alert.exchangeSellOrderType ?? 'market',
              limitOffsetPct: alert.exchangeLimitOffsetPct ?? 0,
              customTemplate: alert.exchangeTemplate,
            }
          : { enabled: false },
      });

      const parts: string[] = ['سرور ۲۴/۷'];
      if (alert.channels.telegram) {
        parts.push(delivery.telegram?.ok ? 'تلگرام ✓' : `تلگرام ✕${delivery.telegram?.error ? ` (${delivery.telegram.error.slice(0, 70)})` : ''}`);
      }
      if (alert.channels.webhook) {
        parts.push(delivery.webhook?.ok ? 'وبهوک ✓' : `وبهوک ✕${delivery.webhook?.error ? ` (${delivery.webhook.error.slice(0, 70)})` : ''}`);
      }
      if (alert.channels.exchange) {
        const label = delivery.exchange?.preset || alert.exchangePresetId?.toUpperCase() || 'صرافی';
        if (delivery.exchange?.ok) {
          const detail = delivery.exchange.summaryFa ? ` (${delivery.exchange.summaryFa.slice(0, 120)})` : '';
          parts.push(`${label} ✓${detail}`);
        } else {
          const errDetail = delivery.exchange?.error ? `: ${delivery.exchange.error.slice(0, 140)}` : '';
          parts.push(`${label} ✕${errDetail}`);
        }
        console.log(
          `[AlertEngine] Fired ${alert.kind} alert=${alert.id} pair=${alert.pairLabel} tf=${alert.timeframe} action=${signalAction || 'auto'} exit=${Boolean(meta?.isExit)} exchange=${label} ok=${Boolean(delivery.exchange?.ok)}${delivery.exchange?.error ? ` err="${delivery.exchange.error}"` : ''}`
        );
      }
      deliverySummary = parts.join(' · ');
    }
    alert.lastDeliverySummary = deliverySummary;

    const evt: StoredServerEvent = {
      id: `sevt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      ownerHash: alert.ownerHash,
      alertId: alert.id,
      kind: alert.kind,
      pairLabel: alert.pairLabel,
      timeframe: alert.kind === 'price' ? undefined : alert.timeframe,
      targetPrice: alert.targetPrice,
      triggeredPrice,
      signalSummary,
      message: alert.message,
      triggeredAt: now,
      deliverySummary,
    };

    events.unshift(evt);
    // Keep per-owner event history bounded
    const perOwnerCount = new Map<string, number>();
    events = events.filter((e) => {
      const c = (perOwnerCount.get(e.ownerHash) ?? 0) + 1;
      perOwnerCount.set(e.ownerHash, c);
      return c <= MAX_EVENTS_PER_OWNER;
    });

    persistStore();
  };

  const runBackgroundTick = async () => {
    if (isTickRunning) return;
    const activeAlerts = alerts.filter((a) => a.active);
    if (activeAlerts.length === 0) return;

    isTickRunning = true;
    let mutated = false;

    try {
      // 1. Evaluate active PRICE alerts grouped by unique market pair
      const priceGroups = new Map<string, { market: AlertMarketDescriptor; list: StoredServerAlert[] }>();
      for (const a of activeAlerts) {
        if (a.kind !== 'price') continue;
        const market: AlertMarketDescriptor = {
          marketType: a.marketType,
          symbol: a.symbol,
          chainId: a.chainId,
          pairAddress: a.pairAddress,
        };
        const key = buildMarketKey(market);
        const grp = priceGroups.get(key);
        if (grp) grp.list.push(a);
        else priceGroups.set(key, { market, list: [a] });
      }

      for (const { market, list } of priceGroups.values()) {
        const livePrice = await marketBridge.fetchLivePrice(market).catch(() => null);
        if (livePrice === null || !Number.isFinite(livePrice) || livePrice <= 0) continue;

        for (const alert of list) {
          if (!alert.active) continue;
          const prev = alert.lastObservedPrice;
          alert.lastObservedPrice = livePrice;
          mutated = true;

          if (!prev || !Number.isFinite(prev) || prev <= 0 || prev === livePrice) continue;
          if (alert.frequency === 'every_time' && alert.lastTriggeredAt && Date.now() - alert.lastTriggeredAt < 60_000) {
            continue;
          }

          const crossedUp = prev < alert.targetPrice && livePrice >= alert.targetPrice;
          const crossedDown = prev > alert.targetPrice && livePrice <= alert.targetPrice;
          const hit =
            alert.condition === 'crossing_up'
              ? crossedUp
              : alert.condition === 'crossing_down'
                ? crossedDown
                : crossedUp || crossedDown;

          if (hit) {
            const dirSummary = crossedUp ? 'عبور قیمت به بالا' : 'عبور قیمت به پایین';
            await fireServerAlert(alert, livePrice, dirSummary, undefined, crossedUp ? 'buy' : 'sell');
          }
        }
      }

      // 2. Evaluate active OSCILLATOR, PINE SCRIPT, and VOLUME alerts grouped by (market, timeframe)
      const candleGroups = new Map<
        string,
        { market: AlertMarketDescriptor; timeframe: Timeframe; list: StoredServerAlert[] }
      >();
      for (const a of activeAlerts) {
        if (a.kind !== 'oscillator' && a.kind !== 'pine' && a.kind !== 'volume') continue;
        const market: AlertMarketDescriptor = {
          marketType: a.marketType,
          symbol: a.symbol,
          chainId: a.chainId,
          pairAddress: a.pairAddress,
        };
        const key = `${buildMarketKey(market)}@${a.timeframe}`;
        const grp = candleGroups.get(key);
        if (grp) grp.list.push(a);
        else candleGroups.set(key, { market, timeframe: a.timeframe, list: [a] });
      }

      const now = Date.now();
      for (const [cacheKey, { market, timeframe, list }] of candleGroups.entries()) {
        const hasPineAlerts = list.some((a) => a.kind === 'pine');
        let candles: Candle[] | null = null;
        const cached = candleCache.get(cacheKey);
        const ttl = getCandleCacheTtlMs(timeframe, hasPineAlerts);
        const tfSec = getTimeframeSeconds(timeframe);
        const cachedLastBar = cached?.candles?.[cached.candles.length - 1];
        const barBoundaryCrossed =
          cachedLastBar !== undefined && now >= (cachedLastBar.time + tfSec) * 1000 + 1_500;

        const targetCandleCount = hasPineAlerts ? 1000 : 300;
        if (cached && cached.candles.length >= Math.min(250, targetCandleCount) && now - cached.fetchedAt < ttl && !barBoundaryCrossed) {
          candles = cached.candles;
        } else {
          try {
            const fetched = await marketBridge.fetchRecentCandles(market, timeframe, targetCandleCount);
            if (fetched.length >= 40) {
              candles = fetched;
              candleCache.set(cacheKey, { fetchedAt: now, candles: fetched });
            }
          } catch {
            candles = cached?.candles ?? null;
          }
        }

        if (!candles || candles.length < 40) continue;

        // Merge fresh live exchange klines + real-time ticker price on EVERY 2.5s tick for Pine alerts
        // so both newly-closed candles AND real-time intrabar TSL/SL/TP touches match the chart instantly!
        let effectiveCandles = candles;
        let currentLivePrice: number | null = null;
        if (hasPineAlerts) {
          const [livePrice, freshBars] = await Promise.all([
            marketBridge.fetchLivePrice(market).catch(() => null),
            marketBridge.fetchLatestCandles
              ? marketBridge.fetchLatestCandles(market, timeframe).catch(() => [] as Candle[])
              : Promise.resolve([] as Candle[]),
          ]);
          currentLivePrice =
            livePrice !== null && Number.isFinite(livePrice) && livePrice > 0 ? livePrice : null;

          if (freshBars.length > 0 || currentLivePrice !== null) {
            const merged = [...candles];
            for (const fb of freshBars) {
              if (!Number.isFinite(fb.time) || fb.time <= 0) continue;
              const last = merged[merged.length - 1];
              if (!last || fb.time > last.time) {
                merged.push(fb);
              } else {
                const idx = merged.findIndex((c) => c.time === fb.time);
                if (idx >= 0) {
                  merged[idx] = {
                    ...fb,
                    high: Math.max(merged[idx].high, fb.high),
                    low: Math.min(merged[idx].low, fb.low),
                  };
                }
              }
            }
            if (currentLivePrice !== null && merged.length > 0) {
              const lastIdx = merged.length - 1;
              const lastBar = merged[lastIdx];
              merged[lastIdx] = {
                ...lastBar,
                close: currentLivePrice,
                high: Math.max(lastBar.high, currentLivePrice),
                low: Math.min(lastBar.low, currentLivePrice),
              };
            }
            effectiveCandles = merged.length > targetCandleCount ? merged.slice(-targetCandleCount) : merged;
            candleCache.set(cacheKey, {
              fetchedAt: cached?.fetchedAt ?? now,
              candles: effectiveCandles,
            });
          }
        }

        for (const alert of list) {
          if (!alert.active) continue;

          if (alert.kind === 'oscillator' && alert.oscillatorId && alert.oscillatorCondition) {
            const ev = evaluateOscillatorAlert({
              candles: effectiveCandles,
              oscillatorId: alert.oscillatorId,
              oscillatorParams: alert.oscillatorParams,
              condition: alert.oscillatorCondition,
              threshold: alert.oscillatorThreshold,
              confirmOnClose: alert.confirmOnClose,
            });
            if (!ev) continue;

            // Seed baseline barTime on first run so historical bar never false-triggers immediately
            if (!alert.lastTriggeredBarTime) {
              alert.lastTriggeredBarTime = ev.barTime;
              mutated = true;
              continue;
            }

            if (ev.triggered && ev.barTime > alert.lastTriggeredBarTime) {
              const oscAction: 'buy' | 'sell' =
                alert.oscillatorCondition === 'crossing_down' || alert.oscillatorCondition === 'signal_cross_down'
                  ? 'sell'
                  : 'buy';
              await fireServerAlert(alert, ev.barClose, ev.signalSummary, ev.barTime, oscAction);
            }
          } else if (alert.kind === 'pine' && alert.pineScript && alert.pineSignal) {
            alert.lastCheckedAt = now;
            const ev = evaluatePineAlert({
              candles: effectiveCandles,
              pineScript: alert.pineScript,
              signalFilter: alert.pineSignal,
              allowShort: alert.pineAllowShort ?? true,
              confirmOnClose: alert.confirmOnClose,
              backtestSettings: alert.pineBacktestSettings,
              livePrice: currentLivePrice,
            });
            if (!ev) continue;
            if (ev.error) {
              if (alert.lastEvalError !== ev.error) {
                alert.lastEvalError = ev.error;
                mutated = true;
              }
              continue;
            }
            if (alert.lastEvalError) {
              alert.lastEvalError = undefined;
              mutated = true;
            }

            const closedBarIdx = alert.confirmOnClose
              ? effectiveCandles.length - 2
              : effectiveCandles.length - 1;
            const baselineClosedBarTime =
              effectiveCandles[closedBarIdx]?.time ?? ev.barTime;

            // Seed baseline on first run so historical/already-triggered signals never false-fire
            if (!alert.lastTriggeredBarTime) {
              alert.lastTriggeredBarTime = baselineClosedBarTime;
              if (ev.events.length > 0) {
                const seededKeys = new Set(alert.triggeredEventKeys ?? []);
                for (const sig of ev.events) {
                  seededKeys.add(sig.eventKey);
                }
                alert.triggeredEventKeys = Array.from(seededKeys).slice(-30);
              }
              mutated = true;
              continue;
            }

            for (const sig of ev.events) {
              if (!alert.active) break;
              const alreadyFired = alert.triggeredEventKeys?.includes(sig.eventKey) ?? false;
              if (alreadyFired) continue;

              // When confirmOnClose=false (live forming bar) or on intrabar exits, allow same-bar signals
              // because triggeredEventKeys already seeds pre-existing signals and deduplicates every fired event.
              const isEligible =
                sig.isIntrabarExit || !alert.confirmOnClose
                  ? sig.barTime >= alert.lastTriggeredBarTime
                  : sig.barTime > alert.lastTriggeredBarTime;
              if (!isEligible) continue;

              const activeOrderType =
                sig.signalType === 'sell'
                  ? normalizeExchangeOrderType(alert.exchangeSellOrderType)
                  : normalizeExchangeOrderType(alert.exchangeBuyOrderType);
              const execPrice =
                activeOrderType === 'market' && currentLivePrice !== null && currentLivePrice > 0
                  ? currentLivePrice
                  : sig.triggerPrice;

              await fireServerAlert(
                alert,
                execPrice,
                sig.signalSummary,
                sig.barTime,
                sig.signalType,
                {
                  isExit: sig.isExit,
                  exitReason: sig.exitReason,
                  closedDirection: sig.closedDirection,
                  isIntrabarExit: sig.isIntrabarExit,
                  eventKey: sig.eventKey,
                  updateClosedBarTime: !sig.isIntrabarExit && alert.confirmOnClose,
                }
              );
            }
          } else if (alert.kind === 'volume' && alert.volumeCondition) {
            const ev = evaluateVolumeAlert({
              candles,
              maType: alert.volumeMaType ?? 'sma',
              maLength: alert.volumeMaLength ?? 20,
              condition: alert.volumeCondition,
              threshold: alert.volumeThreshold ?? 0,
              maMultiplier: alert.volumeMaMultiplier ?? 1,
              confirmOnClose: alert.confirmOnClose,
            });
            if (!ev) continue;

            if (!alert.lastTriggeredBarTime) {
              alert.lastTriggeredBarTime = ev.barTime;
              mutated = true;
              continue;
            }

            if (ev.triggered && ev.barTime > alert.lastTriggeredBarTime) {
              const isDrop =
                alert.volumeCondition === 'vol_ma_below_value' ||
                alert.volumeCondition === 'vol_below_ma' ||
                alert.volumeCondition === 'vol_below_value';
              await fireServerAlert(
                alert,
                ev.barClose,
                ev.signalSummary,
                ev.barTime,
                isDrop ? 'sell' : 'buy'
              );
            }
          }
        }
      }

      if (mutated) {
        persistStore();
      }
    } finally {
      isTickRunning = false;
    }
  };

  const timer = setInterval(() => {
    void runBackgroundTick();
  }, POLL_INTERVAL_MS);
  timer.unref?.();

  // ---------------- REST Endpoints ----------------

  app.get('/api/alerts/server', (req, res) => {
    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }

    const since = Number(req.query.since || 0);
    const ownerAlerts = alerts
      .filter((a) => a.ownerHash === ownerHash)
      .map((a) => ({
        id: a.id,
        kind: a.kind,
        pairId: a.pairId,
        pairLabel: a.pairLabel,
        timeframe: a.timeframe,
        active: a.active,
        triggerCount: a.triggerCount,
        lastTriggeredAt: a.lastTriggeredAt,
        lastTriggeredBarTime: a.lastTriggeredBarTime,
        lastSignalSummary: a.lastSignalSummary,
        lastDeliverySummary: a.lastDeliverySummary,
        lastCheckedAt: a.lastCheckedAt,
        lastEvalError: a.lastEvalError,
        hasTelegram: Boolean(a.channels.telegram && a.telegramChatId),
        hasWebhook: Boolean(a.channels.webhook && a.webhookUrl),
        hasExchange: Boolean(
          a.channels.exchange &&
            (a.exchangeWebhookUrl || a.exchangePresetId === 'lbank' || a.exchangePresetId === 'mexc')
        ),
        exchangePresetId: a.exchangePresetId,
        exchangeOrderSize: a.exchangeOrderSize,
        exchangeBuyOrderType: a.exchangeBuyOrderType,
        exchangeSellOrderType: a.exchangeSellOrderType,
      }));

    const ownerEvents = events
      .filter((e) => e.ownerHash === ownerHash && (!Number.isFinite(since) || since <= 0 || e.triggeredAt > since))
      .map(({ ownerHash: _hidden, ...pub }) => pub);

    res.json({
      ok: true,
      workerRunning: true,
      pollIntervalSec: Math.round(POLL_INTERVAL_MS / 1000),
      alerts: ownerAlerts,
      events: ownerEvents,
    });
  });

  app.post('/api/alerts/server', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkMutationRate(ip)) {
      res.status(429).json({ ok: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است.' });
      return;
    }

    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }

    const body = (req.body || {}) as {
      alert?: Record<string, unknown>;
      currentPrice?: number;
      telegram?: { enabled?: boolean; botToken?: string; chatId?: string };
      webhook?: { enabled?: boolean; url?: string; secret?: string };
      exchangeWebhook?: {
        enabled?: boolean;
        presetId?: string;
        url?: string;
        signalToken?: string;
        botId?: string;
        symbolOverride?: string;
        orderSize?: string;
        buyOrderType?: string;
        sellOrderType?: string;
        limitOffsetPct?: number;
        customTemplate?: string;
      };
    };

    const rawAlert = body.alert;
    if (!rawAlert || typeof rawAlert !== 'object') {
      res.status(400).json({ ok: false, error: 'ساختار هشدار معتبر نیست.' });
      return;
    }

    const id = String(rawAlert.id || '').trim();
    if (!SAFE_ID_RE.test(id)) {
      res.status(400).json({ ok: false, error: 'شناسه هشدار معتبر نیست.' });
      return;
    }

    const existingOwnerCount = alerts.filter((a) => a.ownerHash === ownerHash && a.id !== id).length;
    if (existingOwnerCount >= MAX_ALERTS_PER_OWNER) {
      res.status(400).json({ ok: false, error: `حداکثر ${MAX_ALERTS_PER_OWNER} هشدار سرور برای هر کاربر مجاز است.` });
      return;
    }
    if (alerts.length >= MAX_GLOBAL_ALERTS) {
      res.status(503).json({ ok: false, error: 'ظرفیت هشدارهای فعال سرور تکمیل شده است.' });
      return;
    }

    const kind =
      rawAlert.kind === 'oscillator' || rawAlert.kind === 'pine' || rawAlert.kind === 'volume'
        ? rawAlert.kind
        : 'price';
    const marketType: 'cex' | 'mexc_futures' | 'dex' | 'forex' =
      rawAlert.marketType === 'dex'
        ? 'dex'
        : rawAlert.marketType === 'forex'
          ? 'forex'
          : rawAlert.marketType === 'mexc_futures'
            ? 'mexc_futures'
            : 'cex';
    const pairId = String(rawAlert.pairId || '').trim().slice(0, 140);
    const pairLabel = String(rawAlert.pairLabel || 'ETH / USDT').trim().slice(0, 64);
    const timeframe = (VALID_TIMEFRAMES.has(rawAlert.timeframe as Timeframe)
      ? rawAlert.timeframe
      : '15m') as Timeframe;

    let symbol = marketType === 'mexc_futures' ? 'ETH_USDT' : 'ETHUSDT';
    let chainId: string | undefined;
    let pairAddress: string | undefined;

    if (marketType === 'dex') {
      chainId = String(rawAlert.chainId || '').trim().toLowerCase();
      pairAddress = String(rawAlert.pairAddress || '').trim();
      if (!SAFE_CHAIN_RE.test(chainId) || !SAFE_ADDR_RE.test(pairAddress)) {
        res.status(400).json({ ok: false, error: 'مشخصات جفت‌ارز DEX برای پایش سرور معتبر نیست.' });
        return;
      }
      symbol = pairLabel.slice(0, 24);
    } else {
      symbol = parseSymbolFromPairId(
        pairId,
        typeof rawAlert.symbol === 'string' ? rawAlert.symbol : undefined,
        marketType
      );
    }

    // Validate kind-specific parameters
    const targetPrice = Number(rawAlert.targetPrice ?? 0);
    const condition =
      rawAlert.condition === 'crossing_up' || rawAlert.condition === 'crossing_down'
        ? rawAlert.condition
        : 'crossing';

    let oscillatorId: string | undefined;
    let oscillatorParams: Record<string, number> | undefined;
    let oscillatorCondition: OscillatorAlertCondition | undefined;
    let oscillatorThreshold: number | undefined;

    let pineSignal: PineSignalFilter | undefined;
    let pineScript: string | undefined;
    let pineName: string | undefined;
    let pineAllowShort = true;
    let pineBacktestSettings: Partial<BacktestSettings> | undefined;

    let volumeMaType: VolumeMaType | undefined;
    let volumeMaLength: number | undefined;
    let volumeCondition: VolumeAlertCondition | undefined;
    let volumeThreshold: number | undefined;
    let volumeMaMultiplier: number | undefined;

    if (kind === 'price') {
      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        res.status(400).json({ ok: false, error: 'قیمت هدف هشدار معتبر نیست.' });
        return;
      }
    } else if (kind === 'oscillator') {
      oscillatorId = String(rawAlert.oscillatorId || '').trim();
      if (!isSupportedAlertOscillator(oscillatorId)) {
        res.status(400).json({ ok: false, error: 'اسیلاتور انتخاب‌شده پشتیبانی نمی‌شود.' });
        return;
      }
      const rawCond = String(rawAlert.oscillatorCondition || '');
      if (
        rawCond !== 'crossing_up' &&
        rawCond !== 'crossing_down' &&
        rawCond !== 'crossing' &&
        rawCond !== 'signal_cross_up' &&
        rawCond !== 'signal_cross_down'
      ) {
        res.status(400).json({ ok: false, error: 'شرط اسیلاتور معتبر نیست.' });
        return;
      }
      oscillatorCondition = rawCond;
      const thr = Number(rawAlert.oscillatorThreshold ?? 0);
      oscillatorThreshold = Number.isFinite(thr) ? thr : 0;
      if (rawAlert.oscillatorParams && typeof rawAlert.oscillatorParams === 'object') {
        oscillatorParams = {};
        for (const [k, v] of Object.entries(rawAlert.oscillatorParams as Record<string, unknown>)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            oscillatorParams[k.slice(0, 24)] = v;
          }
        }
      }
    } else if (kind === 'pine') {
      const sig = String(rawAlert.pineSignal || 'buy_or_sell');
      pineSignal = sig === 'buy' || sig === 'sell' ? sig : 'buy_or_sell';
      pineScript = String(rawAlert.pineScript || '').trim();
      if (!pineScript || pineScript.length > 131_072) {
        res.status(400).json({ ok: false, error: 'کد پاین اسکریپت خالی یا بزرگ‌تر از ۱۲۸ کیلوبایت است.' });
        return;
      }
      pineName = String(rawAlert.pineName || 'استراتژی پاین').trim().slice(0, 80);
      pineAllowShort = rawAlert.pineAllowShort !== false;
      pineBacktestSettings = sanitizePineBacktestSettings(rawAlert.pineBacktestSettings, pineAllowShort);
    } else if (kind === 'volume') {
      const rawVolCond = rawAlert.volumeCondition;
      if (!isValidVolumeAlertCondition(rawVolCond)) {
        res.status(400).json({ ok: false, error: 'شرط هشدار حجم معتبر نیست.' });
        return;
      }
      volumeCondition = rawVolCond;
      volumeMaType = rawAlert.volumeMaType === 'ema' ? 'ema' : 'sma';
      const rawLen = Number(rawAlert.volumeMaLength ?? 20);
      volumeMaLength = Number.isFinite(rawLen) ? Math.max(1, Math.min(500, Math.round(rawLen))) : 20;
      const rawThr = Number(rawAlert.volumeThreshold ?? 0);
      volumeThreshold = Number.isFinite(rawThr) && rawThr >= 0 ? rawThr : 0;
      const rawMult = Number(rawAlert.volumeMaMultiplier ?? 1);
      volumeMaMultiplier = Number.isFinite(rawMult) && rawMult > 0 && rawMult <= 100 ? rawMult : 1;
    }

    // Validate Telegram, General Webhook & Exchange Signal Bot channels strictly
    const rawChannels = (rawAlert.channels || {}) as Record<string, unknown>;
    const tgEnabled = Boolean(rawChannels.telegram && body.telegram?.enabled);
    const whEnabled = Boolean(rawChannels.webhook && body.webhook?.enabled);
    const exEnabled = Boolean(rawChannels.exchange && body.exchangeWebhook?.enabled);

    let telegramBotTokenEnc: string | undefined;
    let telegramChatId: string | undefined;
    if (tgEnabled) {
      const userToken = typeof body.telegram?.botToken === 'string' ? body.telegram.botToken.trim() : '';
      const envToken = getApiSecret('telegram');
      const chatId = typeof body.telegram?.chatId === 'string' ? body.telegram.chatId.trim() : '';

      if (userToken && !TELEGRAM_TOKEN_REGEX.test(userToken)) {
        res.status(400).json({ ok: false, error: 'فرمت توکن ربات تلگرام معتبر نیست.' });
        return;
      }
      if (!userToken && !TELEGRAM_TOKEN_REGEX.test(envToken)) {
        res.status(400).json({ ok: false, error: 'توکن ربات تلگرام وارد نشده است.' });
        return;
      }
      if (!chatId || !TELEGRAM_CHAT_ID_REGEX.test(chatId)) {
        res.status(400).json({ ok: false, error: 'شناسه چت تلگرام (Chat ID) معتبر نیست.' });
        return;
      }
      telegramBotTokenEnc = userToken ? encryptSecret(userToken, encKey) : undefined;
      telegramChatId = chatId;
    }

    let webhookUrl: string | undefined;
    let webhookSecretEnc: string | undefined;
    if (whEnabled) {
      const rawUrl = typeof body.webhook?.url === 'string' ? body.webhook.url.trim() : '';
      const check = await validatePublicWebhookUrl(rawUrl);
      if (!check.ok) {
        res.status(400).json({ ok: false, error: check.error });
        return;
      }
      webhookUrl = check.url.toString();
      const sec = typeof body.webhook?.secret === 'string' ? body.webhook.secret.trim().slice(0, 256) : '';
      webhookSecretEnc = sec ? encryptSecret(sec, encKey) : undefined;
    }

    let exchangePresetId: ExchangeWebhookPresetId | undefined;
    let exchangeWebhookUrl: string | undefined;
    let exchangeSignalTokenEnc: string | undefined;
    let exchangeBotId: string | undefined;
    let exchangeSymbolOverride: string | undefined;
    let exchangeOrderSize: string | undefined;
    let exchangeBuyOrderType: ExchangeOrderType | undefined;
    let exchangeSellOrderType: ExchangeOrderType | undefined;
    let exchangeLimitOffsetPct: number | undefined;
    let exchangeTemplate: string | undefined;
    if (exEnabled) {
      const ex = body.exchangeWebhook!;
      const presetId: ExchangeWebhookPresetId =
        typeof ex.presetId === 'string' && isValidExchangePresetId(ex.presetId) ? ex.presetId : 'okx';
      const buyType = normalizeExchangeOrderType(ex.buyOrderType);
      const sellType = normalizeExchangeOrderType(ex.sellOrderType);
      const offsetPct = clampLimitOffsetPct(ex.limitOffsetPct ?? 0);
      const tpl = typeof ex.customTemplate === 'string' ? ex.customTemplate.trim() : '';

      if (presetId === 'lbank' || presetId === 'mexc') {
        const hasCreds = presetId === 'mexc' ? hasMexcCredentials(ownerHash) : hasLBankCredentials(ownerHash);
        if (!hasCreds) {
          const exLabel = presetId === 'mexc' ? 'MEXC' : 'LBank';
          res.status(400).json({
            ok: false,
            error: `ابتدا API Key و API Secret صرافی ${exLabel} را در بخش اتصال مستقیم ${exLabel} روی سرور ذخیره کنید.`,
          });
          return;
        }
        exchangePresetId = presetId;
        exchangeWebhookUrl = '';
      } else {
        const rawExUrl = typeof ex.url === 'string' ? ex.url.trim() : '';
        const urlCheck = await validatePublicWebhookUrl(rawExUrl);
        if (!urlCheck.ok) {
          res.status(400).json({ ok: false, error: urlCheck.error });
          return;
        }
        const dryRun = renderExchangeWebhookPayload(presetId, tpl, {
          action: 'buy',
          pairLabel,
          symbol,
          symbolOverride: typeof ex.symbolOverride === 'string' ? ex.symbolOverride.trim().slice(0, 48) : '',
          price: 100,
          timeframe,
          strategyName: pineName || 'ETHLab',
          signalToken: 'test_token',
          botId: typeof ex.botId === 'string' ? ex.botId.trim().slice(0, 64) : '',
          orderSize: typeof ex.orderSize === 'string' ? ex.orderSize.trim().slice(0, 32) : '10',
          buyOrderType: buyType,
          sellOrderType: sellType,
          limitOffsetPct: offsetPct,
        });
        if (!dryRun.ok) {
          res.status(400).json({ ok: false, error: dryRun.error });
          return;
        }
        exchangePresetId = presetId;
        exchangeWebhookUrl = urlCheck.url.toString();
      }
      const rawSigToken = typeof ex.signalToken === 'string' ? ex.signalToken.trim().slice(0, 256) : '';
      exchangeSignalTokenEnc = rawSigToken ? encryptSecret(rawSigToken, encKey) : undefined;
      exchangeBotId = typeof ex.botId === 'string' ? ex.botId.trim().slice(0, 64) : '';
      exchangeSymbolOverride = typeof ex.symbolOverride === 'string' ? ex.symbolOverride.trim().slice(0, 48) : '';
      exchangeOrderSize = typeof ex.orderSize === 'string' ? ex.orderSize.trim().slice(0, 32) : '10';
      exchangeBuyOrderType = buyType;
      exchangeSellOrderType = sellType;
      exchangeLimitOffsetPct = offsetPct;
      exchangeTemplate = tpl.slice(0, 8192);
    }

    const seedPrice =
      typeof body.currentPrice === 'number' && Number.isFinite(body.currentPrice) && body.currentPrice > 0
        ? body.currentPrice
        : undefined;

    const record: StoredServerAlert = {
      id,
      ownerHash,
      kind,
      pairId,
      pairLabel,
      marketType,
      symbol,
      chainId,
      pairAddress,
      timeframe,
      targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
      condition,
      lastObservedPrice: seedPrice,
      oscillatorId,
      oscillatorParams,
      oscillatorCondition,
      oscillatorThreshold,
      pineSignal,
      pineScript,
      pineName,
      pineAllowShort,
      pineBacktestSettings,
      volumeMaType,
      volumeMaLength,
      volumeCondition,
      volumeThreshold,
      volumeMaMultiplier,
      confirmOnClose: rawAlert.confirmOnClose !== false,
      frequency: rawAlert.frequency === 'every_time' ? 'every_time' : 'once',
      message: String(rawAlert.message || '').trim().slice(0, 300),
      active: rawAlert.active !== false,
      channels: {
        browser: Boolean(rawChannels.browser),
        sound: Boolean(rawChannels.sound),
        telegram: tgEnabled,
        webhook: whEnabled,
        exchange: exEnabled,
      },
      telegramBotTokenEnc,
      telegramChatId,
      webhookUrl,
      webhookSecretEnc,
      exchangePresetId,
      exchangeWebhookUrl,
      exchangeSignalTokenEnc,
      exchangeBotId,
      exchangeSymbolOverride,
      exchangeOrderSize,
      exchangeBuyOrderType,
      exchangeSellOrderType,
      exchangeLimitOffsetPct,
      exchangeTemplate,
      createdAt: Date.now(),
      triggerCount: 0,
    };

    // Replace if same owner+id exists, otherwise prepend
    const idx = alerts.findIndex((a) => a.ownerHash === ownerHash && a.id === id);
    if (idx >= 0) {
      alerts[idx] = record;
    } else {
      alerts.unshift(record);
    }
    persistStore();

    res.json({ ok: true, id: record.id });
  });

  app.patch('/api/alerts/server/:id', async (req, res) => {
    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }

    const id = String(req.params.id || '').trim();
    const found = alerts.find((a) => a.ownerHash === ownerHash && a.id === id);
    if (!found) {
      res.status(404).json({ ok: false, error: 'هشدار مورد نظر روی سرور یافت نشد.' });
      return;
    }

    const body = (req.body || {}) as {
      active?: boolean;
      rearm?: boolean;
      exchangeEnabled?: boolean;
      exchangeWebhook?: {
        presetId?: string;
        url?: string;
        signalToken?: string;
        botId?: string;
        symbolOverride?: string;
        orderSize?: string;
        buyOrderType?: string;
        sellOrderType?: string;
        limitOffsetPct?: number;
        customTemplate?: string;
      };
    };
    if (typeof body.active === 'boolean') {
      found.active = body.active;
    }
    if (body.rearm) {
      found.active = true;
      found.lastTriggeredAt = undefined;
    }
    if (typeof body.exchangeEnabled === 'boolean') {
      if (!body.exchangeEnabled) {
        found.channels.exchange = false;
      } else {
        const ex = body.exchangeWebhook || {};
        const presetId: ExchangeWebhookPresetId =
          typeof ex.presetId === 'string' && isValidExchangePresetId(ex.presetId)
            ? ex.presetId
            : found.exchangePresetId ?? 'mexc';
        if (presetId === 'mexc' || presetId === 'lbank') {
          const hasCreds = presetId === 'mexc' ? hasMexcCredentials(ownerHash) : hasLBankCredentials(ownerHash);
          if (!hasCreds) {
            const exLabel = presetId === 'mexc' ? 'MEXC' : 'LBank';
            res.status(400).json({
              ok: false,
              error: `ابتدا کلیدهای API صرافی ${exLabel} را روی سرور ذخیره کنید.`,
            });
            return;
          }
          found.exchangePresetId = presetId;
          found.exchangeWebhookUrl = '';
        } else {
          const rawExUrl = typeof ex.url === 'string' ? ex.url.trim() : found.exchangeWebhookUrl || '';
          const check = await validatePublicWebhookUrl(rawExUrl);
          if (!check.ok) {
            res.status(400).json({ ok: false, error: check.error });
            return;
          }
          found.exchangePresetId = presetId;
          found.exchangeWebhookUrl = check.url.toString();
        }
        const rawSig = typeof ex.signalToken === 'string' ? ex.signalToken.trim().slice(0, 256) : '';
        if (rawSig) found.exchangeSignalTokenEnc = encryptSecret(rawSig, encKey);
        if (typeof ex.botId === 'string') found.exchangeBotId = ex.botId.trim().slice(0, 64);
        if (typeof ex.symbolOverride === 'string') found.exchangeSymbolOverride = ex.symbolOverride.trim().slice(0, 48);
        if (typeof ex.orderSize === 'string') found.exchangeOrderSize = ex.orderSize.trim().slice(0, 32);
        found.exchangeBuyOrderType = normalizeExchangeOrderType(ex.buyOrderType ?? found.exchangeBuyOrderType);
        found.exchangeSellOrderType = normalizeExchangeOrderType(ex.sellOrderType ?? found.exchangeSellOrderType);
        if (ex.limitOffsetPct !== undefined) found.exchangeLimitOffsetPct = clampLimitOffsetPct(ex.limitOffsetPct);
        if (typeof ex.customTemplate === 'string') found.exchangeTemplate = ex.customTemplate.trim().slice(0, 8192);
        found.channels.exchange = true;
      }
    }
    persistStore();
    res.json({
      ok: true,
      active: found.active,
      hasExchange: Boolean(
        found.channels.exchange &&
          (found.exchangeWebhookUrl || found.exchangePresetId === 'lbank' || found.exchangePresetId === 'mexc')
      ),
      exchangePresetId: found.exchangePresetId,
    });
  });

  // Trigger a single controlled test execution of an existing stored server alert through the exact same pipeline
  app.post('/api/alerts/server/:id/test-fire', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkMutationRate(ip)) {
      res.status(429).json({ ok: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است.' });
      return;
    }
    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const found = alerts.find((a) => a.ownerHash === ownerHash && a.id === id);
    if (!found) {
      res.status(404).json({ ok: false, error: 'هشدار مورد نظر روی سرور یافت نشد.' });
      return;
    }

    const body = (req.body || {}) as { action?: string; executeLive?: boolean };
    const action: 'buy' | 'sell' = body.action === 'sell' ? 'sell' : 'buy';
    const executeLive = Boolean(body.executeLive);

    if (!found.channels.exchange) {
      res.status(400).json({
        ok: false,
        error: 'ارسال خودکار به صرافی برای این آلارم خاموش است. ابتدا دکمه «صرافی خاموش» را روشن کنید.',
      });
      return;
    }

    const market: AlertMarketDescriptor = {
      marketType: found.marketType,
      symbol: found.symbol,
      chainId: found.chainId,
      pairAddress: found.pairAddress,
    };
    const livePrice =
      (await marketBridge.fetchLivePrice(market).catch(() => null)) ??
      (found.lastObservedPrice && found.lastObservedPrice > 0 ? found.lastObservedPrice : found.targetPrice || 100);

    const exchangeSignalToken = decryptSecret(found.exchangeSignalTokenEnc, encKey);
    const delivery = await deliverAlertNotifications({
      ownerHash: found.ownerHash,
      fromServerWorker: true,
      isTest: !executeLive,
      kind: found.kind,
      pairLabel: found.pairLabel,
      pairId: found.pairId,
      marketType: found.marketType,
      symbol: found.symbol,
      chainId: found.chainId,
      pairAddress: found.pairAddress,
      timeframe: found.kind === 'price' ? undefined : found.timeframe,
      condition: action === 'buy' ? 'crossing_up' : 'crossing_down',
      targetPrice: found.targetPrice || livePrice,
      triggeredPrice: livePrice,
      signalAction: action,
      isExit: false,
      strategyName: found.pineName || 'ETHLab Strategy',
      signalSummary: `${executeLive ? 'تست واقعی' : 'تست آزمایشی'} سیگنال ${action.toUpperCase()} — ${found.pineName || found.pairLabel}`,
      message: found.message,
      telegram: { enabled: false },
      webhook: { enabled: false },
      exchangeWebhook: {
        enabled: true,
        presetId: found.exchangePresetId ?? 'mexc',
        url: found.exchangeWebhookUrl,
        signalToken: exchangeSignalToken || undefined,
        botId: found.exchangeBotId,
        symbolOverride: found.exchangeSymbolOverride,
        orderSize: found.exchangeOrderSize,
        buyOrderType: found.exchangeBuyOrderType ?? 'market',
        sellOrderType: found.exchangeSellOrderType ?? 'market',
        limitOffsetPct: found.exchangeLimitOffsetPct ?? 0,
        customTemplate: found.exchangeTemplate,
      },
    });

    const exRes = delivery.exchange;
    const label = exRes?.preset || found.exchangePresetId?.toUpperCase() || 'صرافی';
    const summaryText = exRes?.ok
      ? `${label} ✓${exRes.summaryFa ? ` (${exRes.summaryFa.slice(0, 140)})` : ''}`
      : `${label} ✕${exRes?.error ? `: ${exRes.error.slice(0, 160)}` : ''}`;

    found.lastDeliverySummary = `${executeLive ? 'تست واقعی' : 'تست'} · ${summaryText}`;
    persistStore();

    res.status(exRes?.ok ? 200 : 400).json({
      ok: Boolean(exRes?.ok),
      summaryFa: exRes?.summaryFa,
      error: exRes?.error,
      deliverySummary: found.lastDeliverySummary,
    });
  });

  app.delete('/api/alerts/server/:id', (req, res) => {
    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }

    const id = String(req.params.id || '').trim();
    const before = alerts.length;
    alerts = alerts.filter((a) => !(a.ownerHash === ownerHash && a.id === id));
    if (alerts.length !== before) {
      persistStore();
    }
    res.json({ ok: true });
  });

  app.put('/api/alerts/server/channels', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkMutationRate(ip)) {
      res.status(429).json({ ok: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است.' });
      return;
    }

    const ownerHash = readOwnerHash(req);
    if (!ownerHash) {
      res.status(401).json({ ok: false, error: 'شناسه مالک هشدار نامعتبر است.' });
      return;
    }

    const body = (req.body || {}) as {
      telegramBotToken?: string;
      telegramChatId?: string;
      webhookUrl?: string;
      webhookSecret?: string;
      exchangeWebhook?: {
        presetId?: string;
        url?: string;
        signalToken?: string;
        botId?: string;
        symbolOverride?: string;
        orderSize?: string;
        buyOrderType?: string;
        sellOrderType?: string;
        limitOffsetPct?: number;
        customTemplate?: string;
      };
    };

    const userToken = typeof body.telegramBotToken === 'string' ? body.telegramBotToken.trim() : '';
    const chatId = typeof body.telegramChatId === 'string' ? body.telegramChatId.trim() : '';
    const rawWebhookUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
    const webhookSecret = typeof body.webhookSecret === 'string' ? body.webhookSecret.trim().slice(0, 256) : '';

    if (userToken && !TELEGRAM_TOKEN_REGEX.test(userToken)) {
      res.status(400).json({ ok: false, error: 'فرمت توکن ربات تلگرام معتبر نیست.' });
      return;
    }
    if (chatId && !TELEGRAM_CHAT_ID_REGEX.test(chatId)) {
      res.status(400).json({ ok: false, error: 'فرمت Chat ID تلگرام معتبر نیست.' });
      return;
    }

    let validatedUrl: string | undefined;
    if (rawWebhookUrl) {
      const check = await validatePublicWebhookUrl(rawWebhookUrl);
      if (!check.ok) {
        res.status(400).json({ ok: false, error: check.error });
        return;
      }
      validatedUrl = check.url.toString();
    }

    let validatedExUrl: string | undefined;
    let exPreset: ExchangeWebhookPresetId | undefined;
    let exSigTokenEnc: string | undefined;
    let exBotId: string | undefined;
    let exSymOverride: string | undefined;
    let exOrderSize: string | undefined;
    let exBuyOrderType: ExchangeOrderType | undefined;
    let exSellOrderType: ExchangeOrderType | undefined;
    let exLimitOffsetPct: number | undefined;
    let exTemplate: string | undefined;

    if (body.exchangeWebhook && typeof body.exchangeWebhook === 'object') {
      const ex = body.exchangeWebhook;
      if (typeof ex.presetId === 'string' && isValidExchangePresetId(ex.presetId)) {
        exPreset = ex.presetId;
      }
      const rawExUrl = typeof ex.url === 'string' ? ex.url.trim() : '';
      if (rawExUrl && exPreset !== 'lbank' && exPreset !== 'mexc') {
        const check = await validatePublicWebhookUrl(rawExUrl);
        if (!check.ok) {
          res.status(400).json({ ok: false, error: check.error });
          return;
        }
        validatedExUrl = check.url.toString();
      }
      const rawSig = typeof ex.signalToken === 'string' ? ex.signalToken.trim().slice(0, 256) : '';
      if (rawSig) exSigTokenEnc = encryptSecret(rawSig, encKey);
      if (typeof ex.botId === 'string') exBotId = ex.botId.trim().slice(0, 64);
      if (typeof ex.symbolOverride === 'string') exSymOverride = ex.symbolOverride.trim().slice(0, 48);
      if (typeof ex.orderSize === 'string') exOrderSize = ex.orderSize.trim().slice(0, 32);
      if (ex.buyOrderType === 'market' || ex.buyOrderType === 'limit') exBuyOrderType = ex.buyOrderType;
      if (ex.sellOrderType === 'market' || ex.sellOrderType === 'limit') exSellOrderType = ex.sellOrderType;
      if (ex.limitOffsetPct !== undefined) exLimitOffsetPct = clampLimitOffsetPct(ex.limitOffsetPct);
      if (typeof ex.customTemplate === 'string') {
        const trimmedTpl = ex.customTemplate.trim().slice(0, 8192);
        if (trimmedTpl) {
          const dry = renderExchangeWebhookPayload(exPreset ?? 'okx', trimmedTpl, {
            action: 'buy',
            pairLabel: 'ETH / USDT',
            price: 2500,
            buyOrderType: exBuyOrderType ?? 'market',
            sellOrderType: exSellOrderType ?? 'market',
            limitOffsetPct: exLimitOffsetPct ?? 0,
          });
          if (!dry.ok) {
            res.status(400).json({ ok: false, error: dry.error });
            return;
          }
        }
        exTemplate = trimmedTpl;
      }
    }

    let updatedCount = 0;
    for (const a of alerts) {
      if (a.ownerHash !== ownerHash) continue;
      if (a.channels.telegram) {
        if (userToken) a.telegramBotTokenEnc = encryptSecret(userToken, encKey);
        if (chatId) a.telegramChatId = chatId;
      }
      if (a.channels.webhook) {
        if (validatedUrl) a.webhookUrl = validatedUrl;
        if (webhookSecret) a.webhookSecretEnc = encryptSecret(webhookSecret, encKey);
      }
      if (a.channels.exchange) {
        if (exPreset) a.exchangePresetId = exPreset;
        if (validatedExUrl) a.exchangeWebhookUrl = validatedExUrl;
        if (exSigTokenEnc) a.exchangeSignalTokenEnc = exSigTokenEnc;
        if (exBotId !== undefined) a.exchangeBotId = exBotId;
        if (exSymOverride !== undefined) a.exchangeSymbolOverride = exSymOverride;
        if (exOrderSize !== undefined) a.exchangeOrderSize = exOrderSize;
        if (exBuyOrderType !== undefined) a.exchangeBuyOrderType = exBuyOrderType;
        if (exSellOrderType !== undefined) a.exchangeSellOrderType = exSellOrderType;
        if (exLimitOffsetPct !== undefined) a.exchangeLimitOffsetPct = exLimitOffsetPct;
        if (exTemplate !== undefined) a.exchangeTemplate = exTemplate;
      }
      updatedCount++;
    }

    if (updatedCount > 0) {
      persistStore();
    }
    res.json({ ok: true, updatedCount });
  });

  return {
    stop: () => clearInterval(timer),
  };
}
