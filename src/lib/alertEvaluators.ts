import type { BacktestSettings, Candle } from '../types/market.ts';
import { runPineBacktest } from './pineEngine.ts';
import {
  computeTechnicalIndicators,
  createDefaultIndicatorConfig,
  getIndicatorDefinition,
  type ActiveIndicatorConfig,
} from './technicalIndicators.ts';

export type OscillatorAlertCondition =
  | 'crossing_up'
  | 'crossing_down'
  | 'crossing'
  | 'signal_cross_up'
  | 'signal_cross_down';

export type PineSignalFilter = 'buy_or_sell' | 'buy' | 'sell';

export interface AlertOscillatorSpec {
  id: string;
  shortName: string;
  nameFa: string;
  defaultThreshold: number;
  quickThresholds: number[];
  hasSignalLine: boolean;
  signalCrossLabels?: { up: string; down: string };
}

export const ALERT_OSCILLATORS: AlertOscillatorSpec[] = [
  {
    id: 'rsi',
    shortName: 'RSI',
    nameFa: 'شاخص قدرت نسبی (RSI)',
    defaultThreshold: 30,
    quickThresholds: [20, 30, 50, 70, 80],
    hasSignalLine: false,
  },
  {
    id: 'macd',
    shortName: 'MACD',
    nameFa: 'مکدی (MACD)',
    defaultThreshold: 0,
    quickThresholds: [0],
    hasSignalLine: true,
    signalCrossLabels: { up: 'تقاطع صعودی MACD بالای Signal (خرید)', down: 'تقاطع نزولی MACD زیر Signal (فروش)' },
  },
  {
    id: 'stoch',
    shortName: 'Stochastic',
    nameFa: 'استوکاستیک (%K / %D)',
    defaultThreshold: 20,
    quickThresholds: [20, 50, 80],
    hasSignalLine: true,
    signalCrossLabels: { up: 'تقاطع صعودی %K بالای %D (خرید)', down: 'تقاطع نزولی %K زیر %D (فروش)' },
  },
  {
    id: 'stochRsi',
    shortName: 'Stoch RSI',
    nameFa: 'استوکاستیک آر‌اس‌آی',
    defaultThreshold: 20,
    quickThresholds: [20, 50, 80],
    hasSignalLine: true,
    signalCrossLabels: { up: 'تقاطع صعودی K بالای D (خرید)', down: 'تقاطع نزولی K زیر D (فروش)' },
  },
  {
    id: 'cci',
    shortName: 'CCI',
    nameFa: 'شاخص کانال کالا (CCI)',
    defaultThreshold: -100,
    quickThresholds: [-200, -100, 0, 100, 200],
    hasSignalLine: false,
  },
  {
    id: 'willr',
    shortName: 'Williams %R',
    nameFa: 'ویلیامز درصد آر (%R)',
    defaultThreshold: -80,
    quickThresholds: [-80, -50, -20],
    hasSignalLine: false,
  },
  {
    id: 'mfi',
    shortName: 'MFI',
    nameFa: 'شاخص جریان پول (MFI)',
    defaultThreshold: 20,
    quickThresholds: [20, 50, 80],
    hasSignalLine: false,
  },
  {
    id: 'cmf',
    shortName: 'CMF',
    nameFa: 'جریان پول چایکین (CMF)',
    defaultThreshold: 0,
    quickThresholds: [-0.1, 0, 0.1],
    hasSignalLine: false,
  },
  {
    id: 'ao',
    shortName: 'Awesome Osc',
    nameFa: 'اسیلاتور شگفت‌انگیز (AO)',
    defaultThreshold: 0,
    quickThresholds: [0],
    hasSignalLine: false,
  },
  {
    id: 'adx',
    shortName: 'ADX / DMI',
    nameFa: 'قدرت روند (ADX / DI)',
    defaultThreshold: 25,
    quickThresholds: [20, 25, 35, 50],
    hasSignalLine: true,
    signalCrossLabels: { up: 'تقاطع صعودی +DI بالای -DI (خرید)', down: 'تقاطع نزولی +DI زیر -DI (فروش)' },
  },
];

const ALLOWED_OSC_IDS = new Set(ALERT_OSCILLATORS.map((o) => o.id));

export function isSupportedAlertOscillator(id: string): boolean {
  return ALLOWED_OSC_IDS.has(id);
}

export function getAlertOscillatorSpec(id: string): AlertOscillatorSpec | undefined {
  return ALERT_OSCILLATORS.find((o) => o.id === id);
}

export function getOscillatorConditionLabelFa(
  condition: OscillatorAlertCondition,
  threshold?: number,
  oscillatorId?: string
): string {
  const spec = oscillatorId ? getAlertOscillatorSpec(oscillatorId) : undefined;
  if (condition === 'signal_cross_up') {
    return spec?.signalCrossLabels?.up ?? 'تقاطع صعودی خط سیگنال (خرید)';
  }
  if (condition === 'signal_cross_down') {
    return spec?.signalCrossLabels?.down ?? 'تقاطع نزولی خط سیگنال (فروش)';
  }
  const lvl = typeof threshold === 'number' && Number.isFinite(threshold) ? threshold : 0;
  if (condition === 'crossing_up') return `عبور به بالای ${lvl}`;
  if (condition === 'crossing_down') return `عبور به پایین ${lvl}`;
  return `برخورد با سطح ${lvl}`;
}

export function getPineSignalLabelFa(filter: PineSignalFilter): string {
  if (filter === 'buy') return 'فقط سیگنال خرید (Buy)';
  if (filter === 'sell') return 'فقط سیگنال فروش (Sell)';
  return 'هر دو سیگنال خرید و فروش (Buy / Sell)';
}

export interface OscillatorEvalResult {
  triggered: boolean;
  barTime: number;
  barClose: number;
  primaryValue: number;
  secondaryValue?: number;
  signalSummary: string;
}

/**
 * Pure TypeScript evaluator for built-in oscillators (runs identically on Node.js server & browser).
 */
export function evaluateOscillatorAlert(params: {
  candles: Candle[];
  oscillatorId: string;
  oscillatorParams?: Record<string, number>;
  condition: OscillatorAlertCondition;
  threshold?: number;
  confirmOnClose?: boolean;
}): OscillatorEvalResult | null {
  const { candles, oscillatorId, oscillatorParams, condition, threshold = 0, confirmOnClose = true } = params;
  if (!isSupportedAlertOscillator(oscillatorId)) return null;
  if (!candles || candles.length < 40) return null;

  const def = getIndicatorDefinition(oscillatorId);
  const baseCfg = createDefaultIndicatorConfig(oscillatorId);
  if (!def || !baseCfg) return null;

  const mergedParams: Record<string, number> = { ...baseCfg.params };
  if (oscillatorParams && typeof oscillatorParams === 'object') {
    for (const p of def.params) {
      const raw = oscillatorParams[p.key];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        mergedParams[p.key] = Math.min(p.max, Math.max(p.min, raw));
      }
    }
  }

  const config: ActiveIndicatorConfig = {
    id: oscillatorId,
    visible: true,
    params: mergedParams,
  };

  const results = computeTechnicalIndicators(candles, [config]);
  const computed = results[0];
  if (!computed || computed.series.length === 0) return null;

  const targetIdx = confirmOnClose ? candles.length - 2 : candles.length - 1;
  const prevIdx = targetIdx - 1;
  if (prevIdx < 0 || targetIdx >= candles.length) return null;

  // Determine main & signal series for signal-line crossovers
  let mainSeries = computed.series[0];
  let signalSeries = computed.series[1];
  if (oscillatorId === 'macd') {
    mainSeries = computed.series.find((s) => s.key === 'macd') ?? computed.series[0];
    signalSeries = computed.series.find((s) => s.key === 'signal') ?? computed.series[1];
  } else if (oscillatorId === 'adx') {
    if (condition === 'signal_cross_up' || condition === 'signal_cross_down') {
      mainSeries = computed.series.find((s) => s.key === 'plusDi') ?? computed.series[1];
      signalSeries = computed.series.find((s) => s.key === 'minusDi') ?? computed.series[2];
    } else {
      mainSeries = computed.series.find((s) => s.key === 'adx') ?? computed.series[0];
    }
  }

  const prevMain = mainSeries?.values[prevIdx];
  const currMain = mainSeries?.values[targetIdx];
  if (!Number.isFinite(prevMain) || !Number.isFinite(currMain)) return null;

  const bar = candles[targetIdx];

  if (condition === 'signal_cross_up' || condition === 'signal_cross_down') {
    if (!signalSeries) return null;
    const prevSig = signalSeries.values[prevIdx];
    const currSig = signalSeries.values[targetIdx];
    if (!Number.isFinite(prevSig) || !Number.isFinite(currSig)) return null;

    const crossedUp = prevMain <= prevSig && currMain > currSig;
    const crossedDown = prevMain >= prevSig && currMain < currSig;
    const triggered = condition === 'signal_cross_up' ? crossedUp : crossedDown;

    return {
      triggered,
      barTime: bar.time,
      barClose: bar.close,
      primaryValue: currMain,
      secondaryValue: currSig,
      signalSummary: `${computed.titleWithParams}: ${currMain.toFixed(2)} ${condition === 'signal_cross_up' ? '▲ عبور صعودی از' : '▼ عبور نزولی از'} ${currSig.toFixed(2)}`,
    };
  }

  const crossedUp = prevMain < threshold && currMain >= threshold;
  const crossedDown = prevMain > threshold && currMain <= threshold;
  let triggered = false;
  if (condition === 'crossing_up') triggered = crossedUp;
  else if (condition === 'crossing_down') triggered = crossedDown;
  else triggered = crossedUp || crossedDown;

  return {
    triggered,
    barTime: bar.time,
    barClose: bar.close,
    primaryValue: currMain,
    signalSummary: `${computed.titleWithParams}: ${currMain.toFixed(2)} (${getOscillatorConditionLabelFa(condition, threshold, oscillatorId)})`,
  };
}

export interface PineEvalResult {
  triggered: boolean;
  signalType: 'buy' | 'sell' | null;
  barTime: number;
  barClose: number;
  strategyName: string;
  signalSummary: string;
  error?: string;
}

const DEFAULT_ALERT_BACKTEST_SETTINGS: BacktestSettings = {
  initialCapital: 10_000,
  positionSizePct: 100,
  commissionPct: 0.05,
  stopLossPct: 0,
  takeProfitPct: 0,
  allowShort: true,
};

/**
 * Pure TypeScript sandboxed Pine Script v5 signal evaluator (zero eval/Function).
 */
export function evaluatePineAlert(params: {
  candles: Candle[];
  pineScript: string;
  signalFilter: PineSignalFilter;
  allowShort?: boolean;
  confirmOnClose?: boolean;
}): PineEvalResult | null {
  const { candles, pineScript, signalFilter, allowShort = true, confirmOnClose = true } = params;
  if (!candles || candles.length < 40) return null;
  const code = String(pineScript || '').trim();
  if (!code || code.length > 32_768) return null;

  const targetIdx = confirmOnClose ? candles.length - 2 : candles.length - 1;
  if (targetIdx < 1 || targetIdx >= candles.length) return null;
  const targetBar = candles[targetIdx];

  const bt = runPineBacktest(code, candles, {
    ...DEFAULT_ALERT_BACKTEST_SETTINGS,
    allowShort,
  });

  if (bt.error) {
    return {
      triggered: false,
      signalType: null,
      barTime: targetBar.time,
      barClose: targetBar.close,
      strategyName: bt.strategyName || 'پاین اسکریپت',
      signalSummary: bt.error,
      error: bt.error,
    };
  }

  let detected: 'buy' | 'sell' | null = null;
  let markerLabel = '';

  // Check exact markers on the target bar
  for (let i = bt.markers.length - 1; i >= 0; i--) {
    const m = bt.markers[i];
    if (m.time < targetBar.time) break;
    if (m.time === targetBar.time) {
      if (m.shape === 'arrowUp') {
        detected = 'buy';
        markerLabel = m.text || 'Long';
        break;
      }
      if (m.shape === 'arrowDown') {
        detected = 'sell';
        markerLabel = m.text || 'Short';
        break;
      }
    }
  }

  // Also detect long-only strategy.close("Long") exit signals as Sell when allowShort=false or script only closes long
  if (!detected) {
    for (let i = bt.trades.length - 1; i >= 0; i--) {
      const tr = bt.trades[i];
      if (tr.exitTime < targetBar.time) break;
      if (tr.exitTime === targetBar.time && tr.exitReason === 'سیگنال') {
        detected = tr.direction === 'long' ? 'sell' : 'buy';
        markerLabel = tr.direction === 'long' ? 'Exit Long (Sell)' : 'Exit Short (Buy)';
        break;
      }
    }
  }

  const matchesFilter =
    detected !== null &&
    (signalFilter === 'buy_or_sell' ||
      (signalFilter === 'buy' && detected === 'buy') ||
      (signalFilter === 'sell' && detected === 'sell'));

  return {
    triggered: matchesFilter,
    signalType: matchesFilter ? detected : null,
    barTime: targetBar.time,
    barClose: targetBar.close,
    strategyName: bt.strategyName || 'پاین اسکریپت',
    signalSummary: matchesFilter
      ? `سیگنال ${detected === 'buy' ? 'خرید (BUY ▲)' : 'فروش (SELL ▼)'} — ${bt.strategyName || 'پاین اسکریپت'} (${markerLabel})`
      : '',
  };
}

export type VolumeMaType = 'sma' | 'ema';
export type VolumeAlertCondition =
  | 'vol_ma_below_value'
  | 'vol_ma_above_value'
  | 'vol_below_ma'
  | 'vol_above_ma'
  | 'vol_below_value'
  | 'vol_above_value';

export const VALID_VOLUME_CONDITIONS: readonly VolumeAlertCondition[] = [
  'vol_ma_below_value',
  'vol_ma_above_value',
  'vol_below_ma',
  'vol_above_ma',
  'vol_below_value',
  'vol_above_value',
];

export function isValidVolumeAlertCondition(v: unknown): v is VolumeAlertCondition {
  return typeof v === 'string' && (VALID_VOLUME_CONDITIONS as readonly string[]).includes(v);
}

export function formatCompactVolume(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(val / 1e3).toFixed(2)}K`;
  if (abs >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

export function getVolumeConditionLabelFa(
  condition: VolumeAlertCondition,
  maType: VolumeMaType = 'sma',
  maLength = 20,
  threshold = 0,
  maMultiplier = 1
): string {
  const maTag = `${maType.toUpperCase()}(${maLength})`;
  const thrText = formatCompactVolume(threshold);
  const multText = maMultiplier === 1 ? '' : ` × ${maMultiplier}`;
  switch (condition) {
    case 'vol_ma_below_value':
      return `میانگین حجم ${maTag} کمتر از ${thrText}`;
    case 'vol_ma_above_value':
      return `میانگین حجم ${maTag} بیشتر از ${thrText}`;
    case 'vol_below_ma':
      return `حجم کندل کمتر از ${maTag}${multText}`;
    case 'vol_above_ma':
      return `حجم کندل بیشتر از ${maTag}${multText}`;
    case 'vol_below_value':
      return `حجم کندل کمتر از ${thrText}`;
    case 'vol_above_value':
      return `حجم کندل بیشتر از ${thrText}`;
  }
}

export interface VolumeEvalResult {
  triggered: boolean;
  barTime: number;
  barClose: number;
  currentVolume: number;
  currentVolumeMa: number;
  signalSummary: string;
}

export function computeVolumeMaSeries(
  candles: Candle[],
  maType: VolumeMaType,
  maLength: number
): Float64Array {
  const n = candles.length;
  const len = Math.max(1, Math.min(500, Math.round(maLength || 20)));
  const out = new Float64Array(n).fill(NaN);
  if (n === 0) return out;

  if (maType === 'ema') {
    const k = 2 / (len + 1);
    let ema = Number.isFinite(candles[0].volume) ? candles[0].volume : 0;
    out[0] = ema;
    for (let i = 1; i < n; i++) {
      const v = Number.isFinite(candles[i].volume) ? candles[i].volume : 0;
      ema = v * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  // SMA
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(candles[i].volume) ? candles[i].volume : 0;
    sum += v;
    if (i >= len) {
      const old = Number.isFinite(candles[i - len].volume) ? candles[i - len].volume : 0;
      sum -= old;
    }
    const denom = i < len - 1 ? i + 1 : len;
    out[i] = sum / denom;
  }
  return out;
}

export function evaluateVolumeAlert(params: {
  candles: Candle[];
  maType?: VolumeMaType;
  maLength?: number;
  condition: VolumeAlertCondition;
  threshold?: number;
  maMultiplier?: number;
  confirmOnClose?: boolean;
}): VolumeEvalResult | null {
  const {
    candles,
    maType = 'sma',
    maLength = 20,
    condition,
    threshold = 0,
    maMultiplier = 1,
    confirmOnClose = true,
  } = params;

  if (!candles || candles.length < 5) return null;
  const safeLen = Math.max(1, Math.min(500, Math.round(maLength || 20)));
  const safeMult = Number.isFinite(maMultiplier) && maMultiplier > 0 ? maMultiplier : 1;
  const safeThreshold = Number.isFinite(threshold) && threshold >= 0 ? threshold : 0;

  const targetIdx = confirmOnClose ? candles.length - 2 : candles.length - 1;
  if (targetIdx < 0 || targetIdx >= candles.length) return null;

  const maSeries = computeVolumeMaSeries(candles, maType, safeLen);
  const bar = candles[targetIdx];
  const currVol = Number.isFinite(bar.volume) ? bar.volume : 0;
  const currMa = maSeries[targetIdx];
  if (!Number.isFinite(currMa)) return null;

  let triggered = false;
  switch (condition) {
    case 'vol_ma_below_value':
      triggered = currMa <= safeThreshold;
      break;
    case 'vol_ma_above_value':
      triggered = currMa >= safeThreshold;
      break;
    case 'vol_below_ma':
      triggered = currMa > 0 && currVol <= currMa * safeMult;
      break;
    case 'vol_above_ma':
      triggered = currMa > 0 && currVol >= currMa * safeMult;
      break;
    case 'vol_below_value':
      triggered = currVol <= safeThreshold;
      break;
    case 'vol_above_value':
      triggered = currVol >= safeThreshold;
      break;
  }

  const maTag = `${maType.toUpperCase()}(${safeLen})`;
  return {
    triggered,
    barTime: bar.time,
    barClose: bar.close,
    currentVolume: currVol,
    currentVolumeMa: currMa,
    signalSummary: `حجم: ${formatCompactVolume(currVol)} | ${maTag}: ${formatCompactVolume(currMa)} (${getVolumeConditionLabelFa(condition, maType, safeLen, safeThreshold, safeMult)})`,
  };
}

